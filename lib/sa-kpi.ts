import 'server-only'
import { supabase } from './supabase'
import { SA_KPI_FIELDS, type SaKpiMetric } from './sa-kpi-defs'

export type SaKpiRow = { month: number; short_name: string; metric: SaKpiMetric; value: number }

/** All keyed-in advisor KPI figures for a year (optionally one advisor). */
export async function getSaKpi(year: number, shortName?: string): Promise<SaKpiRow[]> {
  let q = supabase.from('sa_kpi').select('month,short_name,metric,value').eq('year', year)
  if (shortName) q = q.ilike('short_name', shortName)
  const { data, error } = await q
  if (error) {
    console.warn('[KKH] sa_kpi:', error.message)
    return []
  }
  return (data ?? []).map((r: any) => ({ ...r, value: Number(r.value) }))
}

/** One metric over a set of months: sum for counts, average for scores; null when nothing keyed in. */
export function rollup(rows: SaKpiRow[], metric: SaKpiMetric, months: (m: number) => boolean): number | null {
  const kind = SA_KPI_FIELDS.find(f => f.key === metric)?.kind ?? 'count'
  const vals = rows.filter(r => r.metric === metric && months(r.month)).map(r => r.value)
  if (!vals.length) return null
  const sum = vals.reduce((s, v) => s + v, 0)
  return kind === 'score' ? Math.round((sum / vals.length) * 10) / 10 : sum
}
