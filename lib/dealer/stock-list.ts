import 'server-only'
import { supabase } from '@/lib/supabase'
import { can } from '@/lib/roles'
import type { SessionUser } from '@/lib/session-core'
import { getModelGroupMap } from '@/lib/models'
import { groupOf, type ModelGroup } from '@/lib/model-defs'
import { sameAdvisor } from './data'

// Stock tab › one list: ready stock (any month) + in transit + THIS month's FDP allocation.
// Each car has a stable key '<FDP month YYYY-MM>:<FDP sequence>' — the same in TOTAL_STOCK
// and FDPDetails — so a KKH OS tag stays on the car when Toyota later assigns a chassis.
// Toyota's export is the official record: if it shows a booking on a car, that wins and a
// different KKH OS tag is flagged.

export type TagKind = 'order' | 'swap_out' | 'd2d_out'
export type StockTag = { car_key: string; kind: TagKind; rco_no: string | null; outlet: string | null; note: string | null; tagged_by: string | null; tagged_at: string }
export type CarType = 'STOCK' | 'IN_TRANSIT' | 'FDP' | 'SWAP_IN' | 'MANUAL' // SWAP_IN = Toyota swap-in without chassis yet; MANUAL = only in the owner's sheet (e.g. D2D)

export type StockCar = {
  car_key: string
  type: CarType
  month: string | null           // 'YYYY-MM'
  group: ModelGroup | 'Unknown'
  model_code: string | null
  colour: string | null
  opt_accy: string | null
  seq: string | null
  chassis: string | null
  year: number | null
  ap: string | null
  di: string | null
  receipt: string | null
  export_rco: string | null      // booking shown by Toyota's export
  tag: StockTag | null           // KKH OS tag (booking or transfer out)
  rco: string | null             // booking in effect (export first, else KKH tag)
  rco_source: 'toyota' | 'kkh' | 'sheet' | null
  customer: string | null        // null when hidden from this user
  sa: string | null              // advisor full name
  warning: string | null
  // PDS / LSVM (owner, 17 Dec 2026) — every car in the list (swap/D2D out cars are already gone);
  // kept in records 'car_check:<chassis>', or 'car_check:<car_key>' before a chassis is assigned.
  pds: { on: string; by: string | null } | null
  lsvm: { on: string; by: string | null } | null
  under_reg: boolean          // booking Status "Registered" (registered / registering) or STM JPJ Reg = Y
  check_alert: 'pds' | 'lsvm' | null
  pending_transfer?: boolean // only in the owner's FDP N sheet: Seq# known, waiting for the other outlet's transfer
  outlet_code: string | null     // transfer out: outlet code / name (Master Reference › Outlets)
  outlet_name: string | null
  from_code: string | null       // outlet the car came from: swap-in partner, else our own outlet
  from_name: string | null       // its display name (Master Reference › Outlets)
  plan_type: string | null       // owner's FDP N sheet › In (FDP, CF-FDP, SWAP, D2D, CF-D2D)
  plan_month: string | null      // owner's FDP N sheet › Month, as 'YYYY-MM'
  plan_source: 'sheet' | 'kkh' | null // where Type/From/Month came from; null = new car, not set yet
}

export type OpenBooking = { rco_no: string; rco_date: string | null; model_code: string | null; colour: string | null; opt_accy: string | null; customer_name: string | null; advisor_name: string | null }

const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()
// Colours come as ="218" from the CSV export — keep just the code.
export const cleanColour = (s: string | null | undefined) => up(s).replace(/^="?|"$/g, '').replace(/"/g, '') || null
const ym = (d: string | null | undefined) => (d ? d.slice(0, 7) : null)
const keyOf = (month: string | null, seq: string | null, fallback: string) => (month && seq ? `${month}:${String(seq).trim()}` : fallback)
const TYPE_ORDER: Record<CarType, number> = { STOCK: 0, IN_TRANSIT: 1, FDP: 2, SWAP_IN: 3, MANUAL: 4 }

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

// Optional accessories are 2-character codes; exports list them in any order (80KB = KB80).
const accyKey = (s: string | null | undefined) => (up(s).replace(/\s/g, '').match(/.{1,2}/g) ?? []).sort().join('')

/** Booking ↔ car match: same model code, colour and optional accessories. */
export const matches = (car: { model_code: string | null; colour: string | null; opt_accy: string | null }, b: OpenBooking) =>
  up(car.model_code) === up(b.model_code) && cleanColour(car.colour) === cleanColour(b.colour) && accyKey(car.opt_accy) === accyKey(b.opt_accy)

export type Outlet = { outlet_code: string; outlet_name: string | null }
export type ToyotaSwap = { type: 'SWAP_IN' | 'SWAP_OUT'; seq: string | null; model_code: string | null; group: ModelGroup | 'Unknown'; colour: string | null; chassis: string | null; rco_no: string | null; remarks: string | null; plan: string | null }
/** Our own outlet code (bookings are 331R…) — never a transfer-out destination. */
export const OWN_OUTLET = '331'

export type OutCar = { key: string; kind: 'Swap out' | 'D2D out'; seq: string | null; chassis: string | null; model_code: string | null; group: ModelGroup | 'Unknown'; colour: string | null; to_code: string | null; to_name: string | null; source: 'Toyota' | 'Your sheet' | 'KKH OS'; note: string | null; tag_key?: string | null /* KKH OS tag — removing it cancels the transfer */ }
export type SoldCar = { chassis: string; model_code: string | null; group: ModelGroup | 'Unknown'; customer: string | null; advisor_name: string | null; reg_date: string | null; invoice_date: string | null; plan_type: string | null; from_code: string | null }
export type Accounting = { sheetRows: number; inList: number; manual: number; out: number; sold: number; notInSheet: number }

/** Months as 'YYYY-MM'. */
export const nextYm = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }

export async function getStockList(user: SessionUser): Promise<{
  cars: StockCar[]; nextCars: StockCar[]; swaps: ToyotaSwap[]; openBookings: OpenBooking[]; outlets: Outlet[]; allOutlets: Outlet[]; month: string; nextMonth: string
  calendarMonth: string; needsRollover: boolean; swapIn: StockCar[]; swapOut: OutCar[]; sold: SoldCar[]; accounting: Accounting
}> {
  // "N month" = the stock month the owner last started (Stock tab › Start <month> list).
  // Until they start the new calendar month, the list stays on the old month and a reminder shows.
  const calendarMonth = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)
  const { data: setting } = await supabase.from('app_settings').select('value').eq('key', 'stock_month').maybeSingle()
  const saved = /^\d{4}-\d{2}$/.test(setting?.value ?? '') ? setting!.value as string : null
  const month = saved && saved <= calendarMonth ? saved : calendarMonth
  const needsRollover = calendarMonth > month
  const nextMonth = nextYm(month)
  const [map, stock, alloc, tags, openOrders, outletRows, planRows, carPlans, salesRows, checkRows, statusRows] = await Promise.all([
    getModelGroupMap(),
    all<any>((a, b) => supabase.from('dealer_stock').select('stock_key,stock_type,fdp_month,fdp_seq,ap_date,di_date,outlet_receipt_date,model_code,chassis_no,ext_colour,opt_accy,model_year,rco_no').eq('active', true).order('stock_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_allocations').select('alloc_key,fdp_type,fdp_seq,allocation_plan_date,di_date,model_code,chassis_no,colour,opt_accy,rco_no,remarks').eq('active', true).order('alloc_key').range(a, b)),
    all<StockTag>((a, b) => supabase.from('stock_tags').select('car_key,kind,rco_no,outlet,note,tagged_by,tagged_at').order('car_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_orders').select('rco_no,rco_date,model_code,ext_colour,opt_accy,customer_name,advisor_name,matched_chassis,jpj_reg').eq('active', true).order('rco_no').range(a, b)),
    all<Outlet>((a, b) => supabase.from('outlets').select('outlet_code,outlet_name').order('outlet_code').range(a, b)),
    all<any>((a, b) => supabase.from('fdp_plan').select('*').order('plan_key').range(a, b)),
    all<any>((a, b) => supabase.from('car_plan').select('car_key,in_type,from_code,month').order('car_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_sales').select('chassis_no,rco_no,model_code,customer_name,advisor_name,reg_date,invoice_date').gte('invoice_date', `${Number(month.slice(0, 4)) - 1}-01-01`).order('chassis_no').range(a, b)),
    all<any>((a, b) => supabase.from('records').select('sync_key,meta').eq('category', 'car_check').order('id').range(a, b)),
    all<any>((a, b) => supabase.from('order_inputs').select('rco_no,order_status').eq('order_status', 'registered').order('rco_no').range(a, b)),
  ])
  const outletName = new Map(outletRows.map(o => [up(o.outlet_code), o.outlet_name]))
  const outlets = outletRows.filter(o => up(o.outlet_code) !== OWN_OUTLET)
  const tagOf = new Map(tags.map(t => [t.car_key, t]))
  const base = (key: string, type: CarType, m: string | null, x: any, colour: string | null): StockCar => ({
    car_key: key, type, month: m, group: groupOf(map, x.model_code), model_code: x.model_code ?? null,
    colour: cleanColour(colour), opt_accy: x.opt_accy ? up(x.opt_accy) : null, seq: x.fdp_seq ?? null,
    chassis: x.chassis_no ? up(x.chassis_no) : null, year: x.model_year ?? null, ap: x.ap_date ?? null,
    di: x.di_date ?? null, receipt: x.outlet_receipt_date ?? null, export_rco: x.rco_no ? up(x.rco_no) : null,
    tag: null, rco: null, rco_source: null, customer: null, sa: null, warning: null, pds: null, lsvm: null, under_reg: false, check_alert: null, outlet_code: null, outlet_name: null, from_code: null, from_name: null, plan_type: null, plan_month: null, plan_source: null,
  })

  // Build one section: TOTAL_STOCK rows passing `keepStock`, then FDPDetails FDP rows of `fdpMonth`.
  const build = (keepStock: (t: CarType, m: string | null) => boolean, fdpMonth: string) => {
    const cars: StockCar[] = []
    const seen = new Set<string>()
    for (const s of stock) {
      const t = up(s.stock_type) as CarType
      const m = ym(s.fdp_month)
      if (!['STOCK', 'IN_TRANSIT', 'FDP'].includes(t) || !keepStock(t, m)) continue
      const key = keyOf(m, s.fdp_seq, `CH:${up(s.chassis_no) || s.stock_key}`)
      if (seen.has(key)) continue
      seen.add(key)
      cars.push(base(key, t, m, s, s.ext_colour))
    }
    for (const a of alloc) {
      if (up(a.fdp_type) !== 'FDP' || ym(a.allocation_plan_date) !== fdpMonth) continue
      const key = keyOf(fdpMonth, a.fdp_seq, `AL:${a.alloc_key}`)
      if (seen.has(key)) continue
      seen.add(key)
      cars.push(base(key, 'FDP', fdpMonth, { ...a, model_year: null, ap_date: null, outlet_receipt_date: null }, a.colour))
    }
    for (const a of alloc) {
      if (up(a.fdp_type) !== 'SWAP_IN' || ym(a.allocation_plan_date) !== fdpMonth) continue
      if (a.chassis_no && stock.some(s => up(s.chassis_no) === up(a.chassis_no))) continue
      const key = keyOf(fdpMonth, a.fdp_seq, `AL:${a.alloc_key}`)
      if (seen.has(key)) continue
      seen.add(key)
      cars.push(base(key, 'SWAP_IN', fdpMonth, { ...a, model_year: null, ap_date: null, outlet_receipt_date: null }, a.colour))
    }
    return cars
  }
  const cars = build((t, m) => t === 'STOCK' || t === 'IN_TRANSIT' || m === month, month)
  const nextCars = build((t, m) => t === 'FDP' && m === nextMonth, nextMonth)

  // From: Toyota's SWAP_IN rows say 'Swapped with <outlet code>' (same month + seq as the car).
  const swapFrom = new Map<string, string>()
  for (const a of alloc) {
    if (up(a.fdp_type) !== 'SWAP_IN') continue
    const code = String(a.remarks ?? '').match(/swapped\s+with\s+([A-Z0-9]+)/i)?.[1]
    if (code) swapFrom.set(keyOf(ym(a.allocation_plan_date), a.fdp_seq, ''), up(code))
  }
  void swapFrom // Toyota's swap remark is shown in the swap list; From is the owner's call

  // Owner's own "FDP N" sheet wins for Type / Month / From — matched by chassis, else Seq#.
  // N-month cars prefer the "FDP N" tab, next-month cars the "FDP N+1" tab.
  const MONS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  const toYm = (label: string | null, ref: string) => {
    const i = MONS.indexOf(up(label).slice(0, 3))
    if (i < 0) return null
    const [ry, rm] = ref.split('-').map(Number)
    const y = i + 1 > rm + 1 ? ry - 1 : i + 1 === 1 && rm === 12 ? ry + 1 : ry // Jan seen in Dec = next year; later months = last year
    return `${y}-${String(i + 1).padStart(2, '0')}`
  }
  const isN1 = (tab: string) => /n\s*\+\s*1/i.test(tab)
  const index = (rows: any[]) => ({ ch: new Map(rows.filter(r => r.chassis_no).map(r => [up(r.chassis_no), r])), seq: new Map(rows.filter(r => r.seq).map(r => [String(r.seq).trim(), r])) })
  const nIdx = index(planRows.filter(r => !isN1(r.tab))), n1Idx = index(planRows.filter(r => isN1(r.tab)))
  const apply = (list: StockCar[], first: ReturnType<typeof index>, second: ReturnType<typeof index>, ref: string) => {
    for (const c of list) {
      const p = (c.chassis && (first.ch.get(c.chassis) ?? second.ch.get(c.chassis))) || (c.seq && (first.seq.get(String(c.seq).trim()) ?? second.seq.get(String(c.seq).trim()))) || null
      if (!p) {
        // Not in the sheet: Owner/Manager's choice in KKH OS, else blank (Month = month it arrived).
        const k = kkhPlan.get(c.car_key)
        if (k) {
          c.plan_source = 'kkh'
          c.plan_type = k.in_type ?? null
          c.plan_month = k.month ?? null
          if (k.from_code) { c.from_code = up(k.from_code); c.from_name = outletName.get(c.from_code) || c.from_code }
        }
        continue
      }
      matchedPlan.add(p.plan_key)
      c.plan_source = 'sheet'
      c.plan_type = p.in_type ?? null
      c.plan_month = toYm(p.month_label, ref)
      if (p.from_code) { c.from_code = up(p.from_code); c.from_name = outletName.get(c.from_code) || c.from_code }
    }
  }
  const kkhPlan = new Map(carPlans.map(r => [r.car_key, r]))
  const matchedPlan = new Set<string>()
  apply(cars, nIdx, n1Idx, month)
  apply(nextCars, n1Idx, nIdx, nextMonth)

  // Every row of the owner's sheet must be accounted for: in the list, out (swap/D2D), sold, or
  // a manual car that no Toyota report shows (D2D bought on credit) — those join the list.
  const soldChassis = new Set(salesRows.map(s => up(s.chassis_no)))
  // A sheet row whose booking is registered (in the Sales Register, or STM "JPJ Reg" = Y) is done — not stock.
  const soldRco = new Set(salesRows.map(s => up(s.rco_no)).filter(Boolean))
  const orderOf = new Map(openOrders.map(o => [up(o.rco_no), o]))
  const isRegisteredRco = (rco: string | null) => !!rco && (soldRco.has(up(rco)) || !!orderOf.get(up(rco))?.jpj_reg)
  const toyotaOutSeq = new Map(alloc.filter(a => up(a.fdp_type) === 'SWAP_OUT').map(a => [String(a.fdp_seq).trim(), a]))
  const outCode = (loc: string | null) => { const c = up(loc).split(/[\/\\\s]/)[0]; return c && c !== OWN_OUTLET && c !== 'IQH' ? c : null }
  const sheetOut: OutCar[] = []
  const acc: Accounting = { sheetRows: 0, inList: 0, manual: 0, out: 0, sold: 0, notInSheet: 0 }
  const addManual = (rows: any[], list: StockCar[], ref: string, countIt: boolean) => {
    for (const p of rows) {
      if (countIt) acc.sheetRows++
      if (matchedPlan.has(p.plan_key)) { if (countIt) acc.inList++; continue }
      if (p.chassis_no && soldChassis.has(up(p.chassis_no))) { if (countIt) acc.sold++; continue }
      if (isRegisteredRco(p.rco_no)) { if (countIt) acc.sold++; continue }
      const to = /^(swap|d2d)/i.test(p.status ?? '') ? outCode(p.location) : null
      if (to || (p.seq && toyotaOutSeq.has(String(p.seq).trim()))) {
        if (countIt) acc.out++
        if (to) sheetOut.push({ key: `S:${p.plan_key}`, kind: /d2d/i.test(p.status ?? '') ? 'D2D out' : 'Swap out', seq: p.seq, chassis: p.chassis_no, model_code: p.model_code, group: groupOf(map, p.model_code), colour: p.colour, to_code: to, to_name: outletName.get(to) ?? null, source: 'Your sheet', note: p.status })
        continue
      }
      // Marked D2D / swap out in KKH OS (Stock tab) → it has left: show it under Swap / D2D out, not as stock.
      const m = toYm(p.month_label, ref) ?? ref
      const outTag = tagOf.get(keyOf(m, p.seq, `SHEET:${p.plan_key}`)) ?? (p.seq ? tags.find(t => t.kind !== 'order' && t.car_key.endsWith(`:${String(p.seq).trim()}`)) : undefined)
      if (outTag && outTag.kind !== 'order') {
        if (countIt) acc.out++
        const oc = outTag.outlet ? up(outTag.outlet) : null
        sheetOut.push({ key: `K:${outTag.car_key}`, kind: outTag.kind === 'd2d_out' ? 'D2D out' : 'Swap out', seq: p.seq, chassis: p.chassis_no ? up(p.chassis_no) : null, model_code: p.model_code, group: groupOf(map, p.model_code), colour: cleanColour(p.colour), to_code: oc, to_name: oc ? outletName.get(oc) ?? null : null, source: 'KKH OS', note: outTag.note ?? null, tag_key: outTag.car_key })
        continue
      }
      if (countIt) acc.manual++
      // Model code / chassis missing in the sheet → take them from the booking in STM when it has them.
      const ord = p.rco_no ? orderOf.get(up(p.rco_no)) : null
      const c = base(keyOf(m, p.seq, `SHEET:${p.plan_key}`), 'MANUAL', m, { model_code: p.model_code || ord?.model_code || null, opt_accy: p.accy && p.accy !== '0' ? p.accy : null, fdp_seq: p.seq, chassis_no: p.chassis_no || ord?.matched_chassis || null, model_year: p.model_year ? Number(p.model_year) || null : null, di_date: null }, p.colour || ord?.ext_colour || null)
      c.plan_source = 'sheet'; c.plan_type = p.in_type ?? null; c.plan_month = m
      if (p.from_code) { c.from_code = up(p.from_code); c.from_name = outletName.get(c.from_code) || c.from_code }
      if (p.rco_no) { c.rco = up(p.rco_no); c.rco_source = 'sheet'; c.customer = p.customer; c.sa = p.sa_name }
      // Owner (17 Dec 2026): these are cars still pending transfer from another outlet — only the Seq# is known.
      // Missing = in the sheet with a chassis (or from our own outlet) but in no Toyota report.
      c.pending_transfer = !c.chassis && !!c.from_code && c.from_code !== OWN_OUTLET
      c.warning = c.pending_transfer
        ? `Pending transfer from ${c.from_name ?? c.from_code} — Seq# only, not in any Toyota report yet`
        : 'Missing — only in your FDP N sheet, not in any Toyota report yet'
      list.push(c)
    }
  }
  addManual(planRows.filter(r => !isN1(r.tab)), cars, month, true)
  addManual(planRows.filter(r => isN1(r.tab)), nextCars, nextMonth, false)
  acc.notInSheet = cars.filter(c => !c.plan_source).length

  // Carry forward: anything from an earlier month still in stock shows as CF-<type>.
  for (const [list, ref] of [[cars, month], [nextCars, nextMonth]] as const) {
    for (const c of list) if (c.plan_type && c.plan_month && c.plan_month < ref && !/^CF-/i.test(c.plan_type)) c.plan_type = `CF-${c.plan_type}`
  }

  // Tags, bookings in effect, warnings
  const openByRco = new Map(openOrders.map(o => [up(o.rco_no), o]))
  const everything = [...cars, ...nextCars]
  for (const c of everything) {
    const tag = tagOf.get(c.car_key) ?? null
    c.tag = tag
    if (c.export_rco) {
      c.rco = c.export_rco
      c.rco_source = 'toyota'
      if (tag?.kind === 'order' && up(tag.rco_no) !== c.export_rco) c.warning = `KKH OS tag ${tag.rco_no} differs — Toyota shows ${c.export_rco}`
      else if (tag && tag.kind !== 'order') c.warning = `Marked ${tag.kind === 'swap_out' ? 'swap out' : 'D2D out'} in KKH OS, but Toyota shows booking ${c.export_rco}`
    } else if (tag?.kind === 'order' && tag.rco_no) {
      c.rco = up(tag.rco_no)
      c.rco_source = 'kkh'
      if (!openByRco.has(c.rco)) c.warning = `Booking ${tag.rco_no} is no longer open (invoiced or cancelled) — remove the tag`
    } else if (c.rco_source === 'sheet') {
      // booking + customer from the owner's sheet (manual car)
    } else if (tag && tag.kind !== 'order') {
      c.outlet_code = tag.outlet ? up(tag.outlet) : null
      c.outlet_name = (c.outlet_code && outletName.get(c.outlet_code)) || null
      c.sa = c.outlet_name ?? c.outlet_code
    }
  }
  const need = [...new Set(everything.map(c => c.rco).filter((r): r is string => !!r && !openByRco.has(r)))]
  const closed = new Map<string, any>()
  for (let i = 0; i < need.length; i += 200) {
    const { data } = await supabase.from('dealer_orders').select('rco_no,customer_name,advisor_name').in('rco_no', need.slice(i, i + 200))
    for (const o of data ?? []) closed.set(up(o.rco_no), o)
  }
  const seeAll = can.seeAllDealerData(user.role)
  for (const c of everything) {
    if (!c.rco) continue
    if (c.rco_source === 'sheet' && !openByRco.has(c.rco) && !closed.has(c.rco)) { if (!seeAll) c.customer = null; continue }
    const o = openByRco.get(c.rco) ?? closed.get(c.rco)
    if (!o) continue
    c.sa = o.advisor_name ?? null
    c.customer = seeAll || sameAdvisor(o.advisor_name, user.advisor_name) ? o.customer_name ?? null : null
  }
  // PDS / LSVM (owner, 17 Dec 2026). PDS = pre-delivery service, done after the car arrives and before
  // hand-over. LSVM = long storage vehicle maintenance: PDS done and the car stored more than 3 months
  // (90 days) — a new buyer needs another quick check. Alert when the car is "under register" (booking
  // Status Registered, or STM JPJ Reg = Y) and the check isn't ticked.
  const checkOf = new Map(checkRows.map(r => [String(r.sync_key).replace(/^car_check:/, ''), r.meta ?? {}]))
  const regStatus = new Set(statusRows.map(r => up(r.rco_no)))
  const todayStr = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  for (const c of everything) {
    const k = ((c.chassis && checkOf.get(c.chassis)) || checkOf.get(c.car_key.toUpperCase())) as any
    c.pds = k?.pds_on ? { on: k.pds_on, by: k.pds_by ?? null } : null
    c.lsvm = k?.lsvm_on ? { on: k.lsvm_on, by: k.lsvm_by ?? null } : null
    c.under_reg = !!c.rco && (regStatus.has(up(c.rco)) || !!orderOf.get(up(c.rco))?.jpj_reg)
    const days = c.receipt && c.receipt <= todayStr ? Math.round((Date.parse(todayStr) - Date.parse(c.receipt)) / 86400_000) : 0
    c.check_alert = !c.under_reg ? null : !c.pds ? 'pds' : days > 90 && !c.lsvm ? 'lsvm' : null
  }
  const byCode = (a: StockCar, b: StockCar) => up(a.model_code).localeCompare(up(b.model_code)) || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || (a.month ?? '').localeCompare(b.month ?? '') || Number(a.seq ?? 0) - Number(b.seq ?? 0)
  cars.sort(byCode)
  nextCars.sort(byCode)

  // Toyota's own swap in / swap out rows for this month (for reference).
  const swaps: ToyotaSwap[] = alloc
    .filter(a => ['SWAP_IN', 'SWAP_OUT'].includes(up(a.fdp_type)) && ym(a.allocation_plan_date) === month)
    .map(a => ({ type: up(a.fdp_type) as ToyotaSwap['type'], seq: a.fdp_seq, model_code: a.model_code, group: groupOf(map, a.model_code), colour: cleanColour(a.colour), chassis: a.chassis_no ? up(a.chassis_no) : null, rco_no: a.rco_no ? up(a.rco_no) : null, remarks: a.remarks, plan: a.allocation_plan_date }))
    .sort((a, b) => a.type.localeCompare(b.type) || up(a.model_code).localeCompare(up(b.model_code)))

  // Bookings still waiting for a car (nothing in Toyota's exports, no STM match, no KKH tag).
  const linked = new Set<string>()
  for (const s of stock) if (s.rco_no) linked.add(up(s.rco_no))
  for (const a of alloc) if (a.rco_no) linked.add(up(a.rco_no))
  for (const t of tags) if (t.rco_no) linked.add(up(t.rco_no))
  const openBookings: OpenBooking[] = openOrders
    .filter(o => !o.matched_chassis && !linked.has(up(o.rco_no)))
    .map(o => ({ rco_no: up(o.rco_no), rco_date: o.rco_date, model_code: o.model_code, colour: cleanColour(o.ext_colour), opt_accy: o.opt_accy ? up(o.opt_accy) : null, customer_name: o.customer_name, advisor_name: o.advisor_name }))
    .sort((a, b) => (a.rco_date ?? '').localeCompare(b.rco_date ?? ''))

  // Ledger for the month: Swap/D2D in, Swap/D2D out, Registered/Invoiced.
  const swapIn = cars.filter(c => /^(SWAP|D2D)$/i.test(c.plan_type ?? '') || (c.type === 'SWAP_IN' && !c.plan_type))
  const outKeys = new Set<string>()
  const swapOut: OutCar[] = []
  const pushOut = (o: OutCar) => { const k = o.seq ? `seq:${String(o.seq).trim()}` : `ch:${o.chassis}`; if (outKeys.has(k)) return; outKeys.add(k); swapOut.push(o) }
  for (const o of sheetOut) pushOut(o)
  for (const a of alloc) {
    if (up(a.fdp_type) !== 'SWAP_OUT' || ym(a.allocation_plan_date) !== month) continue
    const to = String(a.remarks ?? '').match(/swapped\s+with\s+([A-Z0-9]+)/i)?.[1]?.toUpperCase() ?? null
    pushOut({ key: `T:${a.alloc_key}`, kind: 'Swap out', seq: a.fdp_seq, chassis: a.chassis_no ? up(a.chassis_no) : null, model_code: a.model_code, group: groupOf(map, a.model_code), colour: cleanColour(a.colour), to_code: to, to_name: to ? outletName.get(to) ?? null : null, source: 'Toyota', note: a.remarks })
  }
  for (const c of [...cars, ...nextCars]) if (c.tag && c.tag.kind !== 'order' && !c.export_rco) {
    pushOut({ key: `K:${c.car_key}`, kind: c.tag.kind === 'd2d_out' ? 'D2D out' : 'Swap out', seq: c.seq, chassis: c.chassis, model_code: c.model_code, group: c.group, colour: c.colour, to_code: c.outlet_code, to_name: c.outlet_name, source: 'KKH OS', note: c.tag.note, tag_key: c.car_key })
  }
  // Owner (17 Dec 2026): a car marked swap / D2D out is no longer our stock — take it out of every list
  // and count. It shows only under Swap/D2D out; removing the tag there (transfer cancelled) brings it back.
  const isGone = (c: StockCar) => !c.export_rco && !!c.tag && c.tag.kind !== 'order'
  for (const list of [cars, nextCars]) for (let i = list.length - 1; i >= 0; i--) if (isGone(list[i])) list.splice(i, 1)
  swapOut.sort((a, b) => up(a.model_code).localeCompare(up(b.model_code)))
  const planByCh = new Map(planRows.filter(p => p.chassis_no).map(p => [up(p.chassis_no), p]))
  const inMonth = (d: string | null) => !!d && d.slice(0, 7) === month
  const sold: SoldCar[] = salesRows.filter(s => inMonth(s.reg_date) || inMonth(s.invoice_date)).map(s => {
    const p = planByCh.get(up(s.chassis_no))
    return { chassis: up(s.chassis_no), model_code: s.model_code, group: groupOf(map, s.model_code), customer: seeAll || sameAdvisor(s.advisor_name, user.advisor_name) ? s.customer_name : null, advisor_name: s.advisor_name, reg_date: s.reg_date, invoice_date: s.invoice_date, plan_type: p?.in_type ?? null, from_code: p?.from_code ? up(p.from_code) : null }
  }).sort((a, b) => (a.reg_date ?? a.invoice_date ?? '').localeCompare(b.reg_date ?? b.invoice_date ?? ''))

  return { cars, nextCars, swaps, openBookings, outlets, allOutlets: outletRows, month, nextMonth, calendarMonth, needsRollover, swapIn, swapOut, sold, accounting: acc }
}
