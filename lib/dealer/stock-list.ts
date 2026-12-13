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
export type CarType = 'STOCK' | 'IN_TRANSIT' | 'FDP'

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
  rco_source: 'toyota' | 'kkh' | null
  customer: string | null        // null when hidden from this user
  sa: string | null              // advisor full name
  warning: string | null
}

export type OpenBooking = { rco_no: string; rco_date: string | null; model_code: string | null; colour: string | null; opt_accy: string | null; customer_name: string | null; advisor_name: string | null }

const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()
// Colours come as ="218" from the CSV export — keep just the code.
export const cleanColour = (s: string | null | undefined) => up(s).replace(/^="?|"$/g, '').replace(/"/g, '') || null
const ym = (d: string | null | undefined) => (d ? d.slice(0, 7) : null)
const keyOf = (month: string | null, seq: string | null, fallback: string) => (month && seq ? `${month}:${String(seq).trim()}` : fallback)
const TYPE_ORDER: Record<CarType, number> = { STOCK: 0, IN_TRANSIT: 1, FDP: 2 }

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

export async function getStockList(user: SessionUser): Promise<{ cars: StockCar[]; openBookings: OpenBooking[]; month: string }> {
  const month = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)
  const [map, stock, alloc, tags, openOrders] = await Promise.all([
    getModelGroupMap(),
    all<any>((a, b) => supabase.from('dealer_stock').select('stock_key,stock_type,fdp_month,fdp_seq,ap_date,di_date,outlet_receipt_date,model_code,chassis_no,ext_colour,opt_accy,model_year,rco_no').eq('active', true).order('stock_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_allocations').select('alloc_key,fdp_type,fdp_seq,allocation_plan_date,di_date,model_code,chassis_no,colour,opt_accy,rco_no').eq('active', true).order('alloc_key').range(a, b)),
    all<StockTag>((a, b) => supabase.from('stock_tags').select('car_key,kind,rco_no,outlet,note,tagged_by,tagged_at').order('car_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_orders').select('rco_no,rco_date,model_code,ext_colour,opt_accy,customer_name,advisor_name,matched_chassis').eq('active', true).order('rco_no').range(a, b)),
  ])
  const tagOf = new Map(tags.map(t => [t.car_key, t]))
  const cars: StockCar[] = []
  const seen = new Set<string>()
  const base = (key: string, type: CarType, m: string | null, x: any, colour: string | null): StockCar => {
    const export_rco = x.rco_no ? up(x.rco_no) : null
    return {
      car_key: key, type, month: m, group: groupOf(map, x.model_code), model_code: x.model_code ?? null,
      colour: cleanColour(colour), opt_accy: x.opt_accy ? up(x.opt_accy) : null, seq: x.fdp_seq ?? null,
      chassis: x.chassis_no ? up(x.chassis_no) : null, year: x.model_year ?? null, ap: x.ap_date ?? null,
      di: x.di_date ?? null, receipt: x.outlet_receipt_date ?? null, export_rco, tag: null, rco: null, rco_source: null,
      customer: null, sa: null, warning: null,
    }
  }

  // ① TOTAL_STOCK: ready stock (any month), in transit, FDP of this month
  for (const s of stock) {
    const t = up(s.stock_type) as CarType
    const m = ym(s.fdp_month)
    if (t !== 'STOCK' && t !== 'IN_TRANSIT' && !(t === 'FDP' && m === month)) continue
    const key = keyOf(m, s.fdp_seq, `CH:${up(s.chassis_no) || s.stock_key}`)
    if (seen.has(key)) continue
    seen.add(key)
    cars.push(base(key, t, m, s, s.ext_colour))
  }
  // ② FDPDetails: this month's FDP allocation not already listed (usually no chassis yet)
  for (const a of alloc) {
    if (up(a.fdp_type) !== 'FDP') continue
    const m = ym(a.allocation_plan_date)
    if (m !== month) continue
    const key = keyOf(m, a.fdp_seq, `AL:${a.alloc_key}`)
    if (seen.has(key)) continue
    seen.add(key)
    cars.push(base(key, 'FDP', m, { ...a, model_year: null, ap_date: null, outlet_receipt_date: null }, a.colour))
  }

  // ③ Tags, bookings in effect, warnings
  const openByRco = new Map(openOrders.map(o => [up(o.rco_no), o]))
  for (const c of cars) {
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
    }
  }
  // customer + SA for the booking in effect (open, or closed for the warning case)
  const need = [...new Set(cars.map(c => c.rco).filter((r): r is string => !!r && !openByRco.has(r)))]
  const closed = new Map<string, any>()
  for (let i = 0; i < need.length; i += 200) {
    const { data } = await supabase.from('dealer_orders').select('rco_no,customer_name,advisor_name').in('rco_no', need.slice(i, i + 200))
    for (const o of data ?? []) closed.set(up(o.rco_no), o)
  }
  const seeAll = can.seeAllDealerData(user.role)
  for (const c of cars) {
    if (!c.rco) continue
    const o = openByRco.get(c.rco) ?? closed.get(c.rco)
    if (!o) continue
    c.sa = o.advisor_name ?? null
    c.customer = seeAll || sameAdvisor(o.advisor_name, user.advisor_name) ? o.customer_name ?? null : null
  }

  cars.sort((a, b) => up(a.model_code).localeCompare(up(b.model_code)) || TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || (a.month ?? '').localeCompare(b.month ?? '') || Number(a.seq ?? 0) - Number(b.seq ?? 0))

  // Bookings still waiting for a car (nothing in Toyota's exports, no STM match, no KKH tag).
  const linked = new Set<string>()
  for (const s of stock) if (s.rco_no) linked.add(up(s.rco_no))
  for (const a of alloc) if (a.rco_no) linked.add(up(a.rco_no))
  for (const t of tags) if (t.rco_no) linked.add(up(t.rco_no))
  const openBookings: OpenBooking[] = openOrders
    .filter(o => !o.matched_chassis && !linked.has(up(o.rco_no)))
    .map(o => ({ rco_no: up(o.rco_no), rco_date: o.rco_date, model_code: o.model_code, colour: cleanColour(o.ext_colour), opt_accy: o.opt_accy ? up(o.opt_accy) : null, customer_name: o.customer_name, advisor_name: o.advisor_name }))
    .sort((a, b) => (a.rco_date ?? '').localeCompare(b.rco_date ?? ''))

  return { cars, openBookings, month }
}
