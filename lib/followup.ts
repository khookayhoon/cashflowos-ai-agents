import 'server-only'
import crypto from 'crypto'
import { supabase } from './supabase'
import { getModelGroupMap } from './models'
import { groupOf } from './model-defs'

// 📋 Booking Follow-up agent — the owner's rules (13 Dec 2026):
//   WHEN      the Owner/Manager types /followup (or /followup <SA>) on Telegram.
//   LOOK AT   open bookings (STM), stock, FDP, KKH OS tags, and this month's orders.
//   PROPOSE   one card per advisor listing what needs chasing.
//   ASK BEFORE adding tasks for the advisor, handing over a WhatsApp draft to forward,
//             and snoozing those items for 7 days. Owner or Manager approves.
//   NEVER     messages advisors or customers itself, changes a booking, tags/untags a car,
//             cancels, deletes, or touches money.
export const RULES = {
  noCarDays: 4,          // booking older than this with no car linked
  notRegisteredDays: 3,  // car in ready stock longer than this, JPJ not registered
  loanPendingDays: 5,    // car linked longer than this, still 'Pending Loan Invoiceable'
  snoozeDays: 7,         // after an approved follow-up, don't flag again for this long
}

export type CheckKind = 'no_car' | 'not_registered' | 'loan_pending' | 'sa_zero'
export type FollowItem = { rco_no: string; customer: string | null; model: string; checks: CheckKind[]; reasons: string[] }
export type FollowGroup = { short: string; full: string | null; items: FollowItem[]; saZero: boolean; month: string }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()
const daysSince = (d: string | null | undefined, today: string) => (d ? Math.floor((Date.parse(today) - Date.parse(d.slice(0, 10))) / 86_400_000) : null)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function all<T>(build: (a: number, b: number) => any): Promise<T[]> {
  const out: T[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await build(a, a + 999)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return out
}

export async function findFollowups(onlyShort?: string | null): Promise<FollowGroup[]> {
  const today = todayMY()
  const monthStart = today.slice(0, 8) + '01'
  const month = `${MON[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}`
  const [map, orders, stock, alloc, tags, advisors, monthOrders, monthSales, snoozes] = await Promise.all([
    getModelGroupMap(),
    all<any>((a, b) => supabase.from('dealer_orders').select('rco_no,rco_date,rco_aging_days,match_aging_days,model_code,advisor_name,customer_name,matched_chassis,jpj_reg,order_status').eq('active', true).order('rco_no').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_stock').select('stock_key,stock_type,fdp_month,fdp_seq,chassis_no,rco_no,outlet_receipt_date').eq('active', true).order('stock_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_allocations').select('alloc_key,rco_no,chassis_no').eq('active', true).not('rco_no', 'is', null).order('alloc_key').range(a, b)),
    all<any>((a, b) => supabase.from('stock_tags').select('car_key,rco_no,chassis_no,tagged_at').eq('kind', 'order').order('car_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_advisors').select('short_name,full_name,role,active').order('short_name').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_orders').select('rco_no,advisor_name').gte('rco_date', monthStart).order('rco_no').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_sales').select('chassis_no,rco_no,advisor_name').gte('rco_date', monthStart).order('chassis_no').range(a, b)),
    all<any>((a, b) => supabase.from('followup_snooze').select('item_key').gte('until', today).order('item_key').range(a, b)),
  ])
  const snoozed = new Set(snoozes.map(s => s.item_key))
  const saList = advisors.filter(a => a.active && /sales advisor/i.test(a.role ?? ''))
  const shortOf = new Map(advisors.filter(a => a.full_name).map(a => [up(a.full_name), a.short_name as string]))
  const fullOf = new Map(advisors.map(a => [a.short_name as string, a.full_name as string | null]))

  // Where is each booking's car?
  const stockByRco = new Map<string, any>(), stockByChassis = new Map<string, any>(), stockByKey = new Map<string, any>()
  for (const s of stock) {
    if (s.rco_no) stockByRco.set(up(s.rco_no), s)
    if (s.chassis_no) stockByChassis.set(up(s.chassis_no), s)
    if (s.fdp_month && s.fdp_seq) stockByKey.set(`${String(s.fdp_month).slice(0, 7)}:${String(s.fdp_seq).trim()}`, s)
  }
  const allocRco = new Set(alloc.map(a => up(a.rco_no)))
  const tagByRco = new Map(tags.map(t => [up(t.rco_no), t]))

  const groups = new Map<string, FollowGroup>()
  const group = (short: string) => {
    let g = groups.get(short)
    if (!g) groups.set(short, (g = { short, full: fullOf.get(short) ?? null, items: [], saZero: false, month }))
    return g
  }

  for (const o of orders) {
    const rco = up(o.rco_no)
    if (snoozed.has(`booking:${rco}`)) continue
    const short = shortOf.get(up(o.advisor_name)) ?? o.advisor_name ?? 'Unassigned'
    const tag = tagByRco.get(rco)
    const car = stockByRco.get(rco) ?? (o.matched_chassis ? stockByChassis.get(up(o.matched_chassis)) : undefined) ?? (tag ? stockByKey.get(tag.car_key) : undefined)
    const linked = !!car || allocRco.has(rco) || !!o.matched_chassis || !!tag
    const checks: CheckKind[] = [], reasons: string[] = []

    const age = o.rco_aging_days ?? daysSince(o.rco_date, today)
    if (!linked && age != null && age > RULES.noCarDays) { checks.push('no_car'); reasons.push(`no car yet (booked ${age} days ago)`) }

    const inStock = car && up(car.stock_type) === 'STOCK'
    const sinceReceipt = inStock ? daysSince(car.outlet_receipt_date, today) : null
    if (inStock && !o.jpj_reg && sinceReceipt != null && sinceReceipt > RULES.notRegisteredDays) {
      checks.push('not_registered'); reasons.push(`car in showroom ${sinceReceipt} days, not registered`)
    }

    const linkedDays = o.match_aging_days ?? (tag ? daysSince(tag.tagged_at, today) : null) ?? (car ? daysSince(car.outlet_receipt_date, today) : null)
    if (linked && /pending loan/i.test(o.order_status ?? '') && linkedDays != null && linkedDays > RULES.loanPendingDays) {
      checks.push('loan_pending'); reasons.push(`loan still pending, car linked ${linkedDays} days`)
    }

    if (checks.length) group(short).items.push({ rco_no: rco, customer: o.customer_name ?? null, model: groupOf(map, o.model_code), checks, reasons })
  }

  // Advisors with no order yet this month (any day of the month).
  const ordered = new Set<string>()
  for (const o of [...monthOrders, ...monthSales]) { const s = shortOf.get(up(o.advisor_name)); if (s) ordered.add(s) }
  for (const a of saList) {
    if (ordered.has(a.short_name) || snoozed.has(`sa_zero:${a.short_name}:${monthStart.slice(0, 7)}`)) continue
    group(a.short_name).saZero = true
  }

  let list = [...groups.values()]
  if (onlyShort) list = list.filter(g => g.short.toLowerCase() === onlyShort.toLowerCase() || (g.full ?? '').toLowerCase().includes(onlyShort.toLowerCase()))
  for (const g of list) g.items.sort((a, b) => a.rco_no.localeCompare(b.rco_no))
  return list.sort((a, b) => b.items.length - a.items.length || a.short.localeCompare(b.short))
}

/** WhatsApp-ready note for the Owner/Manager to forward. The agent never sends it. */
export function draftFor(g: FollowGroup): string {
  const lines = [`Hi ${g.short}, please update me on these today:`]
  g.items.forEach((it, i) => lines.push(`${i + 1}. ${it.rco_no} ${it.customer ?? ''} (${it.model}) – ${it.reasons.join('; ')}`))
  if (g.saZero) lines.push(`${g.items.length ? 'Also: n' : 'N'}o new orders from you yet in ${g.month} — what's your plan this week?`)
  lines.push('Thanks!')
  return lines.join('\n')
}

/** Telegram card text (HTML). */
export function cardFor(g: FollowGroup): string {
  const MAX = 15
  const out = [`📋 <b>Booking follow-up — ${esc(g.short)}</b>`]
  for (const it of g.items.slice(0, MAX)) out.push(`• ${it.rco_no} · ${esc(it.customer ?? '—')} · ${esc(it.model)} — ${esc(it.reasons.join('; '))}`)
  if (g.items.length > MAX) out.push(`…and ${g.items.length - MAX} more (all included)`)
  if (g.saZero) out.push(`⚠️ No orders yet in ${g.month}.`)
  const tasks = g.items.length + (g.saZero ? 1 : 0)
  out.push('', `<b>Approve</b> = add ${tasks} task${tasks === 1 ? '' : 's'} for ${esc(g.short)}, give you a WhatsApp draft to forward, and don't flag these again for ${RULES.snoozeDays} days. Nothing is sent to anyone.`)
  return out.join('\n')
}

export function payloadFor(g: FollowGroup) {
  return { advisor: g.short, advisor_full: g.full, month: g.month, items: g.items, sa_zero: g.saZero, draft: draftFor(g) }
}

export function idempotencyKeyFor(g: FollowGroup): string {
  const sig = crypto.createHash('sha1').update(JSON.stringify([g.items.map(i => i.rco_no + i.checks.join()), g.saZero])).digest('hex').slice(0, 10)
  return `followup:${g.short}:${todayMY()}:${sig}`
}

/** Executor body: runs ONCE after an Owner/Manager YES. Adds tasks + snoozes; returns the draft. */
export async function applyFollowup(payload: any) {
  const advisor = String(payload?.advisor ?? '').trim()
  const items: FollowItem[] = Array.isArray(payload?.items) ? payload.items : []
  if (!advisor) throw new Error('follow-up has no advisor')
  const today = todayMY()
  const until = new Date(Date.parse(today) + RULES.snoozeDays * 86_400_000).toISOString().slice(0, 10)
  const tasks = items.map(it => ({
    title: `[${advisor}] Follow up ${it.rco_no} ${it.customer ?? ''} — ${it.reasons.join('; ')}`.slice(0, 240),
    status: 'open', category: 'task', amount: 0, due_date: today,
    notes: 'Booking Follow-up agent 📋', meta: { source: 'booking-followup', advisor, rco_no: it.rco_no, checks: it.checks },
  }))
  if (payload?.sa_zero) tasks.push({
    title: `[${advisor}] No orders yet in ${payload.month} — agree a plan this week`, status: 'open', category: 'task', amount: 0, due_date: today,
    notes: 'Booking Follow-up agent 📋', meta: { source: 'booking-followup', advisor, rco_no: null as any, checks: ['sa_zero'] },
  })
  if (tasks.length) {
    const { error } = await supabase.from('records').insert(tasks)
    if (error) throw new Error(`could not add tasks: ${error.message}`)
  }
  const snooze = items.map(it => ({ item_key: `booking:${it.rco_no}`, check_kind: it.checks.join(','), rco_no: it.rco_no, advisor, until }))
  if (payload?.sa_zero) snooze.push({ item_key: `sa_zero:${advisor}:${today.slice(0, 7)}`, check_kind: 'sa_zero', rco_no: null as any, advisor, until })
  if (snooze.length) {
    const { error } = await supabase.from('followup_snooze').upsert(snooze, { onConflict: 'item_key' })
    if (error) throw new Error(`could not record the follow-up: ${error.message}`)
  }
  return { kind: 'followup' as const, advisor, tasks: tasks.length, until, draft: String(payload?.draft ?? '') }
}
