import 'server-only'
import { cache } from 'react'
import { supabase } from './supabase'
import { ALL_GROUPS, groupOf, isModelGroup, normCode, type ModelGroup } from './model-defs'

// Full model code → dashboard group, from the Master Reference sheet (model_codes table).
export const getModelGroupMap = cache(async (): Promise<Record<string, ModelGroup>> => {
  const { data } = await supabase.from('model_codes').select('model_code,dashboard_group')
  const out: Record<string, ModelGroup> = {}
  for (const r of data ?? []) out[normCode(r.model_code)] = isModelGroup(r.dashboard_group) ? r.dashboard_group : 'Others'
  return out
})

// Model codes seen in the dealer data that are NOT in the Master Reference (flag, don't guess).
export async function unknownModelCodes(): Promise<{ code: string; n: number }[]> {
  const map = await getModelGroupMap()
  const counts = new Map<string, number>()
  for (const table of ['dealer_sales', 'dealer_orders', 'dealer_stock'] as const) {
    for (let a = 0; ; a += 1000) {
      let q = supabase.from(table).select('model_code').order('model_code').range(a, a + 999)
      if (table !== 'dealer_sales') q = q.eq('active', true)
      const { data, error } = await q
      if (error || !data) break
      for (const r of data) { const c = normCode(r.model_code); if (c && !(c in map)) counts.set(c, (counts.get(c) ?? 0) + 1) }
      if (data.length < 1000) break
    }
  }
  return [...counts.entries()].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n)
}

// Dashboard / brief breakdown by model group, with the year's OAP from the Targets sheet.
export type ModelRow = {
  group: ModelGroup; salesYtd: number; salesMtd: number; ordersOutstanding: number; ordersMtd: number
  stock: number; freeStock: number; oap: number | null; oapPct: number | null
}

const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

export async function modelBreakdown(advisorName?: string | null): Promise<ModelRow[]> {
  const map = await getModelGroupMap()
  const start = todayMY().slice(0, 7) + '-01'
  const year = Number(start.slice(0, 4))
  const rows = new Map<ModelGroup, ModelRow>(ALL_GROUPS.map(g => [g, { group: g, salesYtd: 0, salesMtd: 0, ordersOutstanding: 0, ordersMtd: 0, stock: 0, freeStock: 0, oap: null, oapPct: null }]))
  const byAdv = (q: any) => (advisorName ? q.ilike('advisor_name', advisorName) : q)

  for (let a = 0; ; a += 1000) {
    const { data, error } = await byAdv(supabase.from('dealer_sales').select('chassis_no,model_code,reg_date').gte('reg_date', `${year}-01-01`).lte('reg_date', `${year}-12-31`)).order('chassis_no').range(a, a + 999)
    if (error || !data) break
    for (const s of data as any[]) {
      const r = rows.get(groupOf(map, s.model_code))!
      r.salesYtd++
      if (s.reg_date >= start) r.salesMtd++
    }
    if (data.length < 1000) break
  }
  // STM "JPJ Reg" = Y, not in the Sales Register yet → registered today (and no longer an open order).
  const { getJpjRegistered } = await import('./jpj')
  const jpj = await getJpjRegistered(advisorName).catch(() => [])
  for (const j of jpj) { const r = rows.get(groupOf(map, j.model_code))!; r.salesYtd++; r.salesMtd++ }
  const jpjRco = new Set(jpj.map(j => j.rco_no))
  const { data: orders } = await byAdv(supabase.from('dealer_orders').select('rco_no,model_code,rco_date').eq('active', true))
  for (const o of (orders ?? []) as any[]) {
    if (jpjRco.has(o.rco_no)) continue
    const r = rows.get(groupOf(map, o.model_code))!
    if (o.rco_date && o.rco_date >= start) r.ordersMtd++
    else r.ordersOutstanding++
  }
  if (!advisorName) {
    const [{ data: stock }, { data: oap }] = await Promise.all([
      supabase.from('dealer_stock').select('model_code,rco_no').eq('active', true),
      supabase.from('oap_targets').select('model_group,oap').eq('year', year),
    ])
    for (const s of stock ?? []) {
      const r = rows.get(groupOf(map, s.model_code))!
      r.stock++
      if (!s.rco_no) r.freeStock++
    }
    for (const p of oap ?? []) {
      const r = rows.get(isModelGroup(p.model_group) ? p.model_group : 'Others')!
      if (p.oap != null) r.oap = (r.oap ?? 0) + Number(p.oap)
    }
    for (const r of rows.values()) if (r.oap) r.oapPct = Math.round((r.salesYtd / r.oap) * 1000) / 10
  }
  // Hide the Unknown row when nothing is unknown.
  return [...rows.values()].filter(r => r.group !== 'Unknown' || r.salesYtd + r.ordersOutstanding + r.ordersMtd + r.stock > 0)
}

// ── Supply check per model (Dashboard stock tags) ─────────────────────────────
//   waiting  = open bookings with no car matched and no allocation tied to them
//   free     = cars in stock not tagged to a booking
//   incoming = this month's FDP allocations not yet tied to a booking
//   short    = waiting − (free + incoming), worked out per model code then summed
//   aging    = free cars that arrived at the outlet more than 90 days ago
export type CodeSupply = { code: string; waiting: number; free: number; incoming: number; short: number }
export type ModelSupply = { waiting: number; free: number; incoming: number; short: number; codes: CodeSupply[]; aged: number; oldestFree: string | null }

export async function modelSupply(): Promise<Record<string, ModelSupply>> {
  const map = await getModelGroupMap()
  const now = new Date(Date.now() + 8 * 3600_000)
  const ym = now.toISOString().slice(0, 7)
  const agedBefore = new Date(now.getTime() - 90 * 86400_000).toISOString().slice(0, 10)
  const all = async <T,>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>) => {
    const out: T[] = []
    for (let a = 0; ; a += 1000) { const { data, error } = await q(a, a + 999); if (error || !data) break; out.push(...data); if (data.length < 1000) break }
    return out
  }
  const [orders, stock, allocs] = await Promise.all([
    all<{ rco_no: string; model_code: string | null; matched_chassis: string | null }>((a, b) => supabase.from('dealer_orders').select('rco_no,model_code,matched_chassis').eq('active', true).order('rco_no').range(a, b)),
    all<{ model_code: string | null; rco_no: string | null; outlet_receipt_date: string | null }>((a, b) => supabase.from('dealer_stock').select('model_code,rco_no,outlet_receipt_date').eq('active', true).order('stock_key').range(a, b)),
    all<{ model_code: string | null; rco_no: string | null; allocation_plan_date: string | null }>((a, b) => supabase.from('dealer_allocations').select('model_code,rco_no,allocation_plan_date').eq('active', true).order('alloc_key').range(a, b)),
  ])
  const allocRco = new Set(allocs.map(a => a.rco_no).filter(Boolean) as string[])
  const byCode = new Map<string, CodeSupply>()
  const cs = (code: string | null) => {
    const c = normCode(code) || 'UNKNOWN'
    return byCode.get(c) ?? byCode.set(c, { code: c, waiting: 0, free: 0, incoming: 0, short: 0 }).get(c)!
  }
  for (const o of orders) if (!o.matched_chassis && !allocRco.has(o.rco_no)) cs(o.model_code).waiting++
  const aged = new Map<string, { n: number; oldest: string | null }>()
  for (const s of stock) {
    if (s.rco_no) continue
    cs(s.model_code).free++
    const g = groupOf(map, s.model_code)
    const e = aged.get(g) ?? { n: 0, oldest: null }
    if (s.outlet_receipt_date && s.outlet_receipt_date < agedBefore) e.n++
    if (s.outlet_receipt_date && (!e.oldest || s.outlet_receipt_date < e.oldest)) e.oldest = s.outlet_receipt_date
    aged.set(g, e)
  }
  for (const a of allocs) if (!a.rco_no && String(a.allocation_plan_date ?? '').startsWith(ym)) cs(a.model_code).incoming++
  const out: Record<string, ModelSupply> = {}
  for (const c of byCode.values()) {
    c.short = Math.max(0, c.waiting - c.free - c.incoming)
    const g = groupOf(map, c.code)
    const m = out[g] ?? (out[g] = { waiting: 0, free: 0, incoming: 0, short: 0, codes: [], aged: 0, oldestFree: null })
    m.waiting += c.waiting; m.free += c.free; m.incoming += c.incoming; m.short += c.short
    m.codes.push(c)
  }
  for (const [g, e] of aged) {
    const m = out[g] ?? (out[g] = { waiting: 0, free: 0, incoming: 0, short: 0, codes: [], aged: 0, oldestFree: null })
    m.aged = e.n; m.oldestFree = e.oldest
  }
  for (const m of Object.values(out)) m.codes.sort((a, b) => b.short - a.short || b.waiting - a.waiting)
  return out
}
