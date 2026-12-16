import 'server-only'
import { supabase } from '@/lib/supabase'
import type { OpenBooking, StockCar } from './stock-list'

// Stock by variant (model code) — free cars (FFS) only, with aging and "days to clear".
// Used by the Stock tab (full table) and the Activities tab ("What to push").
//
// Owner's formula (agreed 16 Dec 2026). Registrations only (orders can still fall through);
// waiting orders are NOT counted. No minimum pace, plus guards:
//   adjusted pace (cars/month) = 0.6 × registered last 30 days + 0.3 × days 31–60 + 0.1 × days 61–90
//   days to clear = FFS units ÷ adjusted pace × 30   (null = no sales in 90 days; shown "180+" above 180)
//   low sales = fewer than 3 registrations in 90 days → "check manually"
//   age wins  = any free car older than 180 days → "Aged and slow"
// Sales count per variant family = model code without its last letter, so a new version of the same
// variant (e.g. Yaris NSP151R-BHXGKE2D → …2F) keeps the earlier version's selling rate.

export const AGED = 90
export const OLD = 180

export const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
export const isOutCar = (c: StockCar) => !c.export_rco && !!c.tag && c.tag.kind !== 'order'
export const isFfsCar = (c: StockCar) => !c.rco && !isOutCar(c)
/** Days in stock: ready-stock cars only, counted from Toyota's outlet receipt date. */
export const daysInStock = (c: StockCar, today = todayMY()) =>
  c.type === 'STOCK' && c.receipt && c.receipt <= today ? Math.round((Date.parse(today) - Date.parse(c.receipt)) / 86400_000) : null

export type VariantRow = {
  code: string; group: string
  ffs: number; floor: number; aged: number; oldest: number | null; waiting: number
  win: [number, number, number]  // registered: last 30 days · days 31–60 · days 61–90
  sold: number; soldExact: number
  pace: number                    // adjusted pace, cars / month
  days: number | null             // days to clear (null = no sales in 90 days)
  lowSales: boolean
  action: { text: string; bad: boolean }
}

const family = (code: string) => code.trim().toUpperCase().slice(0, -1)

function actionFor(v: Omit<VariantRow, 'action'>): VariantRow['action'] {
  const d = v.days
  if ((v.oldest ?? 0) > OLD) return { text: `Aged and slow — over ${OLD} days: clearance offer + SA incentive; offer swap / D2D out; hold new FDP for this variant`, bad: true }
  if (v.sold === 0 || d == null) return { text: 'No sales in 3 months — push a clearance offer or swap / D2D out to an outlet that sells it', bad: true }
  if ((v.oldest ?? 0) > AGED && d > 60) return { text: 'Aged and slow — clearance offer + SA incentive; offer swap / D2D out; hold new FDP for this variant', bad: true }
  if (d > 90) return { text: 'Too much stock for the selling rate — hold / reduce next FDP; offer swap out', bad: true }
  if ((v.oldest ?? 0) > AGED) return { text: 'Sell the oldest car first — feature it in content and give SAs a push', bad: true }
  if (d > 45) return { text: 'Watch — promote in this month’s content and leads follow-up', bad: false }
  return { text: 'Normal — sells within about a month', bad: false }
}

/** One row per model code with FFS cars, most urgent (slowest to clear) first. */
export async function getVariantClearance(cars: StockCar[], openBookings: OpenBooking[] = []): Promise<VariantRow[]> {
  const today = todayMY()
  const todayMs = Date.parse(today)
  const since90 = new Date(todayMs - 90 * 86400_000).toISOString().slice(0, 10)
  const sold90 = new Map<string, [number, number, number]>()
  const sold90Exact = new Map<string, number>()
  for (let a = 0; ; a += 1000) {
    const { data } = await supabase.from('dealer_sales').select('model_code,reg_date').gte('reg_date', since90).order('chassis_no').range(a, a + 999)
    for (const r of data ?? []) {
      const k = String(r.model_code ?? '').trim().toUpperCase()
      if (!k || !r.reg_date) continue
      const age = Math.floor((todayMs - Date.parse(r.reg_date)) / 86400_000)
      const w = age < 30 ? 0 : age < 60 ? 1 : 2
      const f = sold90.get(family(k)) ?? [0, 0, 0]
      f[w]++
      sold90.set(family(k), f)
      sold90Exact.set(k, (sold90Exact.get(k) ?? 0) + 1)
    }
    if (!data || data.length < 1000) break
  }

  type Acc = Omit<VariantRow, 'pace' | 'days' | 'lowSales' | 'action'>
  const byCode = new Map<string, Acc>()
  for (const c of cars) {
    if (!isFfsCar(c) || !c.model_code) continue
    const k = c.model_code.trim().toUpperCase()
    const win = sold90.get(family(k)) ?? [0, 0, 0]
    const v = byCode.get(k) ?? { code: k, group: c.group, ffs: 0, floor: 0, aged: 0, oldest: null, waiting: 0, win, sold: win[0] + win[1] + win[2], soldExact: sold90Exact.get(k) ?? 0 }
    v.ffs++
    const d = daysInStock(c, today)
    if (c.type === 'STOCK') v.floor++
    if (d != null && d > AGED) v.aged++
    if (d != null && (v.oldest == null || d > v.oldest)) v.oldest = d
    byCode.set(k, v)
  }
  for (const b of openBookings) { const v = byCode.get(String(b.model_code ?? '').trim().toUpperCase()); if (v) v.waiting++ }

  const rows: VariantRow[] = [...byCode.values()].map(v => {
    const pace = 0.6 * v.win[0] + 0.3 * v.win[1] + 0.1 * v.win[2]
    const base = { ...v, pace, days: pace > 0 ? Math.round((v.ffs / pace) * 30) : null, lowSales: v.sold < 3 }
    return { ...base, action: actionFor(base) }
  })
  // Most urgent first: no sales, then the longest days to clear, then the oldest car.
  const urgency = (v: VariantRow) => v.days ?? Number.MAX_SAFE_INTEGER
  return rows.sort((a, b) => urgency(b) - urgency(a) || (b.oldest ?? -1) - (a.oldest ?? -1) || b.ffs - a.ffs)
}
