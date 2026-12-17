import 'server-only'
import { supabase } from './supabase'
import { getModelGroupMap } from './models'
import { getJpjRegistered } from './jpj'
import { groupOf, isModelGroup, MODEL_GROUPS, type ModelGroup } from './model-defs'

// Sales tab › "Current situation" — the owner's month sheet, built live from the exports.
//   Sale        = car REGISTERED this month (JPJ reg date), Malaysia time.
//   C/F order   = booking made BEFORE this month (carried forward).
//   MTD order   = booking made THIS month.
//   Cancelled   = booking that left STM Outstanding without an invoice (detected from 13 Dec 2026).
//   Forecast    = registered this month + open bookings that have a car linked to them
//                 (ready stock, in transit, FDP allocation, chassis matched in STM, or tagged in KKH OS; each booking once).

export type SituationRow = {
  group: ModelGroup | 'Unknown'
  cf: number; cfSold: number; cfCancelled: number; cfLeft: number
  mtdTarget: number | null; mtd: number; mtdPct: number | null; mtdSold: number; mtdCancelled: number; mtdLeft: number
  sold: number
  forecast: number              // registered + open bookings with a car linked
}

export type CarStatus = 'Ready stock' | 'In transit' | 'FDP allocation' | 'Matched (STM)' | 'Tagged in KKH OS' | 'Pending transfer'
export type ForecastCar = {
  rco_no: string; rco_date: string | null; group: ModelGroup | 'Unknown'; model_code: string | null
  advisor_name: string | null; customer_name: string | null; status: CarStatus; chassis: string | null; registered: boolean
}

export type Situation = {
  month: string                 // 'YYYY-MM'
  salesTarget: number | null
  sales: number
  achPct: number | null
  forecast: number
  forecastGap: number | null
  forecastPct: number | null
  taggedToCome: number          // open bookings with a car linked (forecast minus sales)
  forecastList: ForecastCar[]
  jpjToday: number // of `sales`: JPJ-registered in STM, not in the Sales Register yet
  soldRcos: string[] // booking numbers of this month's registered cars (incl. JPJ today)
  orphanTags: number            // cars tagged to a booking number not in STM
  rows: SituationRow[]
  total: SituationRow
  cancelSince: string           // first day cancellations were tracked
}

const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const pct = (a: number, b: number | null | undefined) => (b ? Math.round((a / b) * 100) : null)
const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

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

export async function getSituation(): Promise<Situation> {
  const today = todayMY()
  const month = today.slice(0, 7)
  const start = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`

  const [map, sales, openOrders, cancelled, closedOrders, stock, alloc, outlet, modelT, kkhTags, manualCars] = await Promise.all([
    getModelGroupMap(),
    all<{ chassis_no: string; model_code: string | null; rco_no: string | null; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_sales').select('chassis_no,model_code,rco_no,rco_date').gte('reg_date', start).lt('reg_date', next).order('chassis_no').range(a, b)),
    all<{ rco_no: string; model_code: string | null; rco_date: string | null; matched_chassis: string | null; jpj_reg: boolean | null; advisor_name: string | null; customer_name: string | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,model_code,rco_date,matched_chassis,jpj_reg,advisor_name,customer_name').eq('active', true).order('rco_no').range(a, b)),
    all<{ rco_no: string; model_code: string | null; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,model_code,rco_date').eq('closed_reason', 'cancelled').gte('closed_at', start).lt('closed_at', next).order('rco_no').range(a, b)),
    // booking dates of closed orders (fallback when the Sales Register has no booking date)
    all<{ rco_no: string; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,rco_date').eq('active', false).order('rco_no').range(a, b)),
    all<{ stock_key: string; chassis_no: string | null; stock_type: string | null; rco_no: string | null }>((a, b) =>
      supabase.from('dealer_stock').select('stock_key,chassis_no,stock_type,rco_no').eq('active', true).order('stock_key').range(a, b)),
    all<{ alloc_key: string; chassis_no: string | null; rco_no: string | null }>((a, b) =>
      supabase.from('dealer_allocations').select('alloc_key,chassis_no,rco_no').eq('active', true).not('rco_no', 'is', null).order('alloc_key').range(a, b)),
    supabase.from('outlet_targets').select('sales').eq('year', y).eq('month', m).maybeSingle(),
    supabase.from('model_targets').select('model_group,order_target').eq('year', y).eq('month', m),
    supabase.from('stock_tags').select('rco_no,chassis_no').eq('kind', 'order'),
    supabase.from('records').select('meta').eq('category', 'manual_car').eq('status', 'active'),
  ])
  // STM "JPJ Reg" = Y but not in the Sales Register yet → registered today (lib/jpj.ts).
  const jpj = await getJpjRegistered().catch(() => [])
  for (const j of jpj) sales.push({ chassis_no: j.chassis_no ?? `JPJ:${j.rco_no}`, model_code: j.model_code, rco_no: j.rco_no, rco_date: j.rco_date })

  const groups: (ModelGroup | 'Unknown')[] = [...MODEL_GROUPS, 'Unknown']
  const blank = (g: SituationRow['group']): SituationRow => ({ group: g, cf: 0, cfSold: 0, cfCancelled: 0, cfLeft: 0, mtdTarget: null, mtd: 0, mtdPct: null, mtdSold: 0, mtdCancelled: 0, mtdLeft: 0, sold: 0, forecast: 0 })
  const rows = new Map(groups.map(g => [g, blank(g)]))
  const row = (code: string | null) => rows.get(groupOf(map, code))!
  for (const t of modelT.data ?? []) {
    const g = isModelGroup(t.model_group) ? t.model_group : null
    if (g && t.order_target != null) rows.get(g)!.mtdTarget = Number(t.order_target)
  }

  const bookedOf = new Map(closedOrders.map(o => [up(o.rco_no), o.rco_date]))
  const isMtd = (d: string | null | undefined) => !!d && d >= start

  // Registered this month → converted to sales.
  const soldRco = new Set<string>()
  const soldChassis = new Set<string>()
  for (const s of sales) {
    soldChassis.add(up(s.chassis_no))
    if (s.rco_no) soldRco.add(up(s.rco_no))
    const r = row(s.model_code)
    r.sold++
    const booked = s.rco_date ?? bookedOf.get(up(s.rco_no)) ?? null
    if (isMtd(booked)) r.mtdSold++
    else r.cfSold++ // booked earlier (or booking date unknown)
  }
  // Still open bookings (skip any already counted as sold, in case exports were taken at different times).
  for (const o of openOrders) {
    if (soldRco.has(up(o.rco_no))) continue
    const r = row(o.model_code)
    if (isMtd(o.rco_date)) r.mtdLeft++
    else r.cfLeft++
  }
  for (const o of cancelled) {
    const r = row(o.model_code)
    if (isMtd(o.rco_date)) r.mtdCancelled++
    else r.cfCancelled++
  }
  for (const r of rows.values()) {
    r.cf = r.cfLeft + r.cfSold + r.cfCancelled
    r.mtd = r.mtdLeft + r.mtdSold + r.mtdCancelled
    r.mtdPct = pct(r.mtd, r.mtdTarget)
  }

  // Forecast: every open booking that has a car linked to it (each booking once).
  // Link order: ready stock → in transit → FDP allocation → chassis matched in STM.
  const RANK: Record<CarStatus, number> = { 'Ready stock': 0, 'In transit': 1, 'FDP allocation': 2, 'Matched (STM)': 3, 'Tagged in KKH OS': 4, 'Pending transfer': 5 }
  const carOf = new Map<string, { status: CarStatus; chassis: string | null }>()
  const link = (rco: string | null, status: CarStatus, chassis: string | null) => {
    const k = up(rco)
    if (!k || (chassis && soldChassis.has(up(chassis)))) return
    const cur = carOf.get(k)
    if (!cur || RANK[status] < RANK[cur.status]) carOf.set(k, { status, chassis: up(chassis) || cur?.chassis || null })
  }
  const stockByChassis = new Map(stock.map(s => [up(s.chassis_no), s]))
  for (const s of stock) {
    const t = up(s.stock_type)
    if (t === 'STOCK') link(s.rco_no, 'Ready stock', s.chassis_no)
    else if (t === 'IN_TRANSIT') link(s.rco_no, 'In transit', s.chassis_no)
  }
  for (const a of alloc) {
    const inStock = a.chassis_no ? stockByChassis.get(up(a.chassis_no)) : undefined
    const t = up(inStock?.stock_type)
    link(a.rco_no, t === 'STOCK' ? 'Ready stock' : t === 'IN_TRANSIT' ? 'In transit' : 'FDP allocation', a.chassis_no)
  }
  for (const o of openOrders) {
    if (!o.matched_chassis) continue
    const t = up(stockByChassis.get(up(o.matched_chassis))?.stock_type)
    link(o.rco_no, t === 'STOCK' ? 'Ready stock' : t === 'IN_TRANSIT' ? 'In transit' : 'Matched (STM)', o.matched_chassis)
  }
  for (const t of kkhTags.data ?? []) link(t.rco_no, 'Tagged in KKH OS', t.chassis_no)
  // Hand-added cars (Stock › "Add a car not in Toyota's reports") with a booking: the car is coming
  // (pending transfer / D2D), so the booking counts as on the way (owner, 17 Dec 2026).
  for (const r of manualCars.data ?? []) if (r.meta?.rco_no) link(r.meta.rco_no, 'Pending transfer', r.meta.chassis ?? null)
  const forecastList: ForecastCar[] = []
  const openRco = new Set<string>()
  for (const o of openOrders) {
    const k = up(o.rco_no)
    openRco.add(k)
    if (soldRco.has(k)) continue
    const car = carOf.get(k)
    if (!car) continue
    forecastList.push({ rco_no: o.rco_no, rco_date: o.rco_date, group: groupOf(map, o.model_code), model_code: o.model_code, advisor_name: o.advisor_name, customer_name: o.customer_name, status: car.status, chassis: car.chassis, registered: !!o.jpj_reg })
    row(o.model_code).forecast++
  }
  forecastList.sort((a, b) => RANK[a.status] - RANK[b.status] || (a.rco_date ?? '').localeCompare(b.rco_date ?? ''))
  // Cars tagged to a booking number that isn't in the STM export (worth checking).
  const orphanTags = [...carOf.keys()].filter(k => !openRco.has(k) && !soldRco.has(k)).length
  for (const s of sales) row(s.model_code).forecast++

  const list = [...rows.values()].filter(r => r.group !== 'Unknown' || r.cf + r.mtd + r.forecast > 0)
  const total = blank('Others')
  for (const r of list) {
    for (const k of ['cf', 'cfSold', 'cfCancelled', 'cfLeft', 'mtd', 'mtdSold', 'mtdCancelled', 'mtdLeft', 'sold', 'forecast'] as const) total[k] += r[k]
    if (r.mtdTarget != null) total.mtdTarget = (total.mtdTarget ?? 0) + r.mtdTarget
  }
  total.mtdPct = pct(total.mtd, total.mtdTarget)

  const salesTarget = outlet.data?.sales != null ? Number(outlet.data.sales) : null
  const forecast = sales.length + forecastList.length
  return {
    month,
    salesTarget,
    sales: sales.length,
    jpjToday: jpj.length,
    soldRcos: sales.map(s => up(s.rco_no)).filter(Boolean),
    achPct: pct(sales.length, salesTarget),
    forecast,
    forecastGap: salesTarget != null ? forecast - salesTarget : null,
    forecastPct: pct(forecast, salesTarget),
    taggedToCome: forecastList.length,
    forecastList,
    orphanTags,
    rows: list,
    total,
    cancelSince: '2026-12-13',
  }
}
