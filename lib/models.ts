import 'server-only'
import { cache } from 'react'
import { supabase } from './supabase'
import { codePrefix, groupOf, MODEL_GROUPS, type ModelGroup } from './model-defs'

// Model-code family → group, read once per request.
export const getModelGroupMap = cache(async (): Promise<Record<string, ModelGroup>> => {
  const { data } = await supabase.from('model_groups').select('code_prefix,model_group')
  return Object.fromEntries((data ?? []).map(r => [String(r.code_prefix).toUpperCase(), r.model_group as ModelGroup]))
})

// Every model-code family seen in the dealer data, with counts and its current group.
export async function modelCodeFamilies() {
  const map = await getModelGroupMap()
  const counts = new Map<string, number>()
  for (const table of ['dealer_sales', 'dealer_orders', 'dealer_stock'] as const) {
    for (let a = 0; ; a += 1000) {
      const { data, error } = await supabase.from(table).select('model_code').order('model_code').range(a, a + 999)
      if (error || !data) break
      for (const r of data) { const p = codePrefix(r.model_code); if (p) counts.set(p, (counts.get(p) ?? 0) + 1) }
      if (data.length < 1000) break
    }
  }
  return [...counts.entries()]
    .map(([prefix, n]) => ({ prefix, n, group: map[prefix] ?? ('Others' as ModelGroup), mapped: prefix in map }))
    .sort((x, y) => MODEL_GROUPS.indexOf(x.group) - MODEL_GROUPS.indexOf(y.group) || y.n - x.n)
}

// Dashboard / brief breakdown by model group.
export type ModelRow = { group: ModelGroup; salesYtd: number; salesMtd: number; ordersOutstanding: number; ordersMtd: number; stock: number; freeStock: number }

const monthStartMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7) + '-01'

export async function modelBreakdown(advisorName?: string | null): Promise<ModelRow[]> {
  const map = await getModelGroupMap()
  const start = monthStartMY()
  const year = start.slice(0, 4)
  const rows = new Map<ModelGroup, ModelRow>(MODEL_GROUPS.map(g => [g, { group: g, salesYtd: 0, salesMtd: 0, ordersOutstanding: 0, ordersMtd: 0, stock: 0, freeStock: 0 }]))
  const byAdv = (q: any) => (advisorName ? q.ilike('advisor_name', advisorName) : q)

  for (let a = 0; ; a += 1000) {
    const { data, error } = await byAdv(supabase.from('dealer_sales').select('chassis_no,model_code,invoice_date').gte('invoice_date', `${year}-01-01`)).order('chassis_no').range(a, a + 999)
    if (error || !data) break
    for (const s of data as any[]) {
      const r = rows.get(groupOf(map, s.model_code))!
      r.salesYtd++
      if (s.invoice_date >= start) r.salesMtd++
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
    const { data: stock } = await supabase.from('dealer_stock').select('model_code,rco_no').eq('active', true)
    for (const s of stock ?? []) {
      const r = rows.get(groupOf(map, s.model_code))!
      r.stock++
      if (!s.rco_no) r.freeStock++
    }
  }
  return [...rows.values()]
}
