import 'server-only'
import { supabase } from '@/lib/supabase'
import { rm } from '@/lib/records'
import { getCarFunnel } from './funnel'
import { getScorecard } from '@/lib/kpi'
import { MONTHS } from '@/lib/kpi-defs'
import { modelBreakdown } from '@/lib/models'
import { getAdvisors } from '@/lib/advisors'
import { saCommitments } from '@/lib/sa'

// The 8am Dealer Morning Brief (Telegram HTML). Pure read-only: builds the text +
// a snapshot of today's numbers (stored by the cron so tomorrow can show deltas).

export type BriefSnapshot = { month?: string; booked: number; matched: number; invoicedMonth: number; registeredMonth: number; bankWaiting: number; bankWaitingRM: number; proofs: number }
export type SyncInfo = { ok: boolean; error?: string; newestFileISO?: string | null; sales?: number; orders?: number; stock?: number } | null

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const myDate = (d = new Date()) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400_000)
const delta = (now: number, prev: number | undefined) => (prev == null || now === prev ? '' : ` (${now > prev ? '+' : ''}${now - prev})`)
const fmtD = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}` }

// Paged read; any failed page is recorded in errs so the brief can say so
// (a failed query must never be shown — or saved — as a real 0).
async function all<T>(errs: string[], label: string, q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await q(a, a + 999)
    if (error) { errs.push(label); break }
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}
const checked = <T extends { error: any }>(errs: string[], label: string, r: T): T => { if (r.error) errs.push(label); return r }

export async function buildDealerBrief(sync: SyncInfo, prev: BriefSnapshot | null) {
  const today = myDate()
  const yesterday = addDays(today, -1)
  const errs: string[] = []

  const [adv, sa, models, funnel, kpi, orders, freeStock, allocDue, bankWaitingRows, proofs, proposed, newInvoices] = await Promise.all([
    getAdvisors(),
    saCommitments(null),
    modelBreakdown(null),
    getCarFunnel(null),
    getScorecard(),
    all<any>(errs, 'orders', (a, b) => supabase.from('dealer_orders').select('rco_no,model_code,advisor_name,rco_aging_days,rco_date').eq('active', true).order('rco_no').range(a, b)),
    all<any>(errs, 'stock', (a, b) => supabase.from('dealer_stock').select('stock_key,model_code,outlet_receipt_date,stock_type').eq('active', true).is('rco_no', null).order('stock_key').range(a, b)),
    supabase.from('dealer_allocations').select('model_code,payment_due_date,fdp_type').eq('active', true).gte('payment_due_date', today).lte('payment_due_date', addDays(today, 3)).then(r => checked(errs, 'allocations', r)),
    all<any>(errs, 'cash in', (a, b) => supabase.from('records').select('id,amount,created_at,meta').eq('category', 'cash_in').eq('status', 'waiting').order('id').range(a, b)),
    supabase.from('payment_proofs').select('id', { count: 'exact', head: true }).eq('status', 'submitted').then(r => checked(errs, 'proofs', r)),
    supabase.from('agent_actions').select('id', { count: 'exact', head: true }).eq('status', 'proposed').then(r => checked(errs, 'approvals', r)),
    supabase.from('dealer_sales').select('chassis_no', { count: 'exact', head: true }).eq('invoice_date', yesterday).then(r => checked(errs, 'sales', r)),
  ])

  const [booked, matched, invoicedMonth, registeredMonth] = funnel.stages.map(s => s.value)
  const bank = bankWaitingRows.filter(r => r.meta?.kind === 'bank_disbursement')
  const bankRM = bank.reduce((s, r) => s + Number(r.amount || 0), 0)
  const oldestBank = bank.map(r => myDate(new Date(r.created_at))).sort()[0]
  const aged = orders
    .map(o => ({ ...o, age: o.rco_aging_days ?? (o.rco_date ? daysBetween(o.rco_date, today) : 0) }))
    .filter(o => o.age > 90)
    .sort((x, y) => y.age - x.age)
  const oldFree = freeStock
    .filter(s => s.outlet_receipt_date && daysBetween(s.outlet_receipt_date, today) > 60)
    .map(s => ({ ...s, age: daysBetween(s.outlet_receipt_date, today) }))
    .sort((x, y) => y.age - x.age)
  const due = (allocDue.data ?? []) as any[]
  const nProofs = proofs.count ?? 0
  const nYes = proposed.count ?? 0

  const monthNow = today.slice(0, 7)
  // Month counters only compare within the same month (no fake drop on the 1st).
  const sameMonth = prev?.month === monthNow
  const snapshot: BriefSnapshot = { month: monthNow, booked, matched, invoicedMonth, registeredMonth, bankWaiting: bank.length, bankWaitingRM: bankRM, proofs: nProofs }
  const L: string[] = []
  L.push(`☀️ <b>KKH OS — Dealer Morning Brief</b>`)
  L.push(`<i>${fmtD(today)} ${today.slice(0, 4)}</i>`)

  // 1) Data check
  L.push('', '<b>1 · Data check</b>')
  if (!sync) L.push('• Drive sync not set up — data is from the last manual import.')
  else if (!sync.ok) L.push(`• ⚠️ Drive sync failed: ${esc(String(sync.error ?? '').slice(0, 160))}`)
  else {
    const fresh = sync.newestFileISO ? myDate(new Date(sync.newestFileISO)) : null
    const stale = fresh ? daysBetween(fresh, today) : null
    L.push(`• Synced ✓ — ${sync.sales ?? 0} sales · ${sync.orders ?? 0} open orders · ${sync.stock ?? 0} stock`)
    if (stale != null && stale >= 2) L.push(`• ⚠️ Newest export is from ${fmtD(fresh!)} (${stale} day${stale > 1 ? 's' : ''} old) — drop yesterday's portal files in Drive.`)
  }

  // 2) Pipeline
  L.push('', '<b>2 · Car pipeline</b>')
  const outN = models.reduce((s, r) => s + r.ordersOutstanding, 0)
  const mtdN = models.reduce((s, r) => s + r.ordersMtd, 0)
  L.push(`📋 ${booked}${delta(booked, prev?.booked)} open bookings (${outN} outstanding · ${mtdN} MTD) → 🚗 ${matched}${delta(matched, prev?.matched)} matched`)
  L.push(`🧾 ${invoicedMonth}${sameMonth ? delta(invoicedMonth, prev?.invoicedMonth) : ''} invoiced · 🪪 ${registeredMonth}${sameMonth ? delta(registeredMonth, prev?.registeredMonth) : ''} registered (this month)`)
  L.push(`Yesterday: ${newInvoices.count ?? 0} car${(newInvoices.count ?? 0) === 1 ? '' : 's'} invoiced`)

  // 2b) By model
  L.push('', '<b>By model</b> <i>(sold MTD / YTD vs OAP · orders out+MTD · stock free)</i>')
  for (const r of models) {
    const oap = r.oap ? ` of ${r.oap} (${r.oapPct}%)` : ''
    const flag = r.group === 'Unknown' ? ' ⚠️ add codes to Master Reference' : ''
    L.push(`• ${esc(r.group)}: ${r.salesMtd} / ${r.salesYtd}${oap} · ${r.ordersOutstanding}+${r.ordersMtd} · ${r.stock} (${r.freeStock})${flag}`)
  }

  // 2c) Advisors vs commitment (YTD)
  const onTrack = sa.rows.filter(r => r.pctYtd != null && r.pctYtd >= 100)
  const behind = sa.rows.filter(r => r.pctYtd != null && r.pctYtd < 100).sort((x, y) => (x.pctYtd ?? 0) - (y.pctYtd ?? 0))
  if (sa.rows.length) {
    const behindTxt = behind.length ? ` · behind: ${behind.slice(0, 4).map(r => `${esc(r.short)} ${r.pctYtd}%`).join(', ')}${behind.length > 4 ? '…' : ''}` : ''
    L.push('', '<b>Advisors vs commitment (YTD)</b>')
    L.push(`✅ ${onTrack.length} of ${sa.rows.length} at or above commitment${behindTxt}`)
  }

  // 3) KPI
  L.push('', `<b>3 · KPI — YTD to ${MONTHS[kpi.month - 1]}</b>`)
  const kpiLines = kpi.cards
    .filter(c => c.hasActual || c.hasTarget)
    .map(c => {
      if (c.kind === 'count') return `• ${c.short}: ${c.actual ?? '—'} / ${c.target ?? '—'}${c.pct != null ? ` = <b>${c.pct}%</b>${c.pct < 100 ? ' 🔴' : ' ✅'}` : ''}`
      return `• ${c.short}: ${c.actual ?? '—'} vs ${c.target ?? '—'}${c.gapPoints != null ? ` (<b>${c.gapPoints > 0 ? '+' : ''}${c.gapPoints} pts</b>)${c.gapPoints < 0 ? ' 🔴' : ' ✅'}` : ''}`
    })
  L.push(...(kpiLines.length ? kpiLines : ['• No targets yet — set them on the KPI Targets page.']))
  const waiting = kpi.cards.filter(c => !c.hasActual).map(c => c.short)
  if (waiting.length) L.push(`<i>Waiting for exports: ${waiting.join(', ')}</i>`)

  // 4) Money + proofs
  L.push('', '<b>4 · Money</b>')
  L.push(`🏦 Bank disbursements waiting: <b>${bank.length}</b>${delta(bank.length, prev?.bankWaiting)} · <b>${rm(bankRM)}</b>${oldestBank ? ` · oldest since ${fmtD(oldestBank)} (${daysBetween(oldestBank, today)}d)` : ''}`)
  L.push(`🧾 Payment proofs waiting for Admin: <b>${nProofs}</b>`)

  // 5) Attention
  L.push('', '<b>5 · Attention</b>')
  // New month: remind the owner to update all stock before starting the new Stock list.
  {
    const { data: sm } = await supabase.from('app_settings').select('value').eq('key', 'stock_month').maybeSingle()
    const cal = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)
    if (sm?.value && /^\d{4}-\d{2}$/.test(sm.value) && cal > sm.value) {
      L.push(`📅 <b>New month:</b> update all stock (Toyota exports + your FDP N sheet → Sync now), check every car is accounted for, then press <b>Start ${cal} list</b> on the Stock tab. Still showing ${sm.value}.`)
    }
  }
  L.push(`⏳ Bookings over 90 days: <b>${aged.length}</b>`)
  for (const o of aged.slice(0, 3)) L.push(`   • ${esc(o.rco_no)} ${esc(o.model_code)} — ${o.age}d — ${esc(adv.short(o.advisor_name))}`)
  L.push(`🏷️ Free stock over 60 days: <b>${oldFree.length}</b>${oldFree[0] ? ` (oldest ${esc(oldFree[0].model_code)}, ${oldFree[0].age}d)` : ''}`)
  L.push(`💳 Toyota FDP payments due in 3 days: <b>${due.length}</b>${due.length ? ` (${due.slice(0, 3).map(d => `${esc(d.model_code)} ${fmtD(d.payment_due_date)}`).join(', ')}${due.length > 3 ? '…' : ''})` : ''}`)
  L.push(`🙋 Approvals waiting for your YES: <b>${nYes}</b>`)

  const facts = {
    byModel: models,
    advisors: sa.rows.map(r => ({ advisor: r.short, ytdPct: r.pctYtd, salesMtd: r.salesMtd, commitMtd: r.commitMtd })),
    pipeline: { booked, outstanding: outN, mtd: mtdN, matched, invoicedMonth, registeredMonth, invoicedYesterday: newInvoices.count ?? 0 },
    kpi: kpi.cards.filter(c => c.hasActual || c.hasTarget).map(c => ({ kpi: c.short, actual: c.actual, target: c.target, pct: c.pct, gapPoints: c.gapPoints })),
    money: { bankWaiting: bank.length, bankWaitingRM: bankRM, proofsWaiting: nProofs },
    attention: { agedBookings: aged.length, topAged: aged.slice(0, 3).map(o => ({ rco: o.rco_no, model: o.model_code, days: o.age, advisor: adv.short(o.advisor_name) })), freeStockOver60: oldFree.length, fdpPaymentsDue3d: due.length, approvalsWaiting: nYes },
  }
  if (errs.length) L.push('', `⚠️ <i>Some numbers couldn't be read (${[...new Set(errs)].join(', ')}) — check KKH OS.</i>`)
  return { message: L.join('\n'), snapshot, facts, today, complete: errs.length === 0 }
}
