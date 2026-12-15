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
  const { data: orders } = await byAdv(supabase.from('dealer_orders').select('model_code,rco_date').eq('active', true))
  for (const o of (orders ?? []) as any[]) {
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
