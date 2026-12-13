import 'server-only'
import { supabase } from './supabase'
import { getModelGroupMap } from './models'
import { groupOf, isModelGroup, MODEL_GROUPS, type ModelGroup } from './model-defs'

// Sales tab › "Current situation" — the owner's month sheet, built live from the exports.
//   Sale        = car REGISTERED this month (JPJ reg date), Malaysia time.
//   C/F order   = booking made BEFORE this month (carried forward).
//   MTD order   = booking made THIS month.
//   Cancelled   = booking that left STM Outstanding without an invoice (detected from 13 Dec 2026).
//   Forecast    = registered this month + cars tagged to a booking that aren't registered yet
//                 (ready stock, in-transit and FDP allocations; each chassis counted once).

export type SituationRow = {
  group: ModelGroup | 'Unknown'
  cf: number; cfSold: number; cfCancelled: number; cfLeft: number
  mtdTarget: number | null; mtd: number; mtdPct: number | null; mtdSold: number; mtdCancelled: number; mtdLeft: number
  sold: number
}

export type Situation = {
  month: string                 // 'YYYY-MM'
  salesTarget: number | null
  sales: number
  achPct: number | null
  forecast: number
  forecastGap: number | null
  forecastPct: number | null
  taggedToCome: number          // forecast minus sales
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

  const [map, sales, openOrders, cancelled, closedOrders, stock, alloc, outlet, modelT] = await Promise.all([
    getModelGroupMap(),
    all<{ chassis_no: string; model_code: string | null; rco_no: string | null; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_sales').select('chassis_no,model_code,rco_no,rco_date').gte('reg_date', start).lt('reg_date', next).order('chassis_no').range(a, b)),
    all<{ rco_no: string; model_code: string | null; rco_date: string | null; matched_chassis: string | null; jpj_reg: boolean | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,model_code,rco_date,matched_chassis,jpj_reg').eq('active', true).order('rco_no').range(a, b)),
    all<{ rco_no: string; model_code: string | null; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,model_code,rco_date').eq('closed_reason', 'cancelled').gte('closed_at', start).lt('closed_at', next).order('rco_no').range(a, b)),
    // booking dates of closed orders (fallback when the Sales Register has no booking date)
    all<{ rco_no: string; rco_date: string | null }>((a, b) =>
      supabase.from('dealer_orders').select('rco_no,rco_date').eq('active', false).order('rco_no').range(a, b)),
    all<{ stock_key: string; chassis_no: string | null; stock_type: string | null; rco_no: string | null }>((a, b) =>
      supabase.from('dealer_stock').select('stock_key,chassis_no,stock_type,rco_no').eq('active', true).not('rco_no', 'is', null).order('stock_key').range(a, b)),
    all<{ alloc_key: string; chassis_no: string | null; rco_no: string | null }>((a, b) =>
      supabase.from('dealer_allocations').select('alloc_key,chassis_no,rco_no').eq('active', true).not('rco_no', 'is', null).order('alloc_key').range(a, b)),
    supabase.from('outlet_targets').select('sales').eq('year', y).eq('month', m).maybeSingle(),
    supabase.from('model_targets').select('model_group,order_target').eq('year', y).eq('month', m),
  ])

  const groups: (ModelGroup | 'Unknown')[] = [...MODEL_GROUPS, 'Unknown']
  const blank = (g: SituationRow['group']): SituationRow => ({ group: g, cf: 0, cfSold: 0, cfCancelled: 0, cfLeft: 0, mtdTarget: null, mtd: 0, mtdPct: null, mtdSold: 0, mtdCancelled: 0, mtdLeft: 0, sold: 0 })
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

  // Forecast: tagged cars still to register, one per chassis.
  const tagged = new Set<string>()
  for (const s of stock) {
    if (!['STOCK', 'IN_TRANSIT'].includes(up(s.stock_type))) continue
    const k = up(s.chassis_no) || s.stock_key
    if (!soldChassis.has(k)) tagged.add(k)
  }
  for (const a of alloc) {
    const k = up(a.chassis_no) || a.alloc_key
    if (!soldChassis.has(k)) tagged.add(k)
  }

  const list = [...rows.values()].filter(r => r.group !== 'Unknown' || r.cf + r.mtd > 0)
  const total = blank('Others')
  for (const r of list) {
    for (const k of ['cf', 'cfSold', 'cfCancelled', 'cfLeft', 'mtd', 'mtdSold', 'mtdCancelled', 'mtdLeft', 'sold'] as const) total[k] += r[k]
    if (r.mtdTarget != null) total.mtdTarget = (total.mtdTarget ?? 0) + r.mtdTarget
  }
  total.mtdPct = pct(total.mtd, total.mtdTarget)

  const salesTarget = outlet.data?.sales != null ? Number(outlet.data.sales) : null
  const forecast = sales.length + tagged.size
  return {
    month,
    salesTarget,
    sales: sales.length,
    achPct: pct(sales.length, salesTarget),
    forecast,
    forecastGap: salesTarget != null ? forecast - salesTarget : null,
    forecastPct: pct(forecast, salesTarget),
    taggedToCome: tagged.size,
    rows: list,
    total,
    cancelSince: '2026-12-13',
  }
}
