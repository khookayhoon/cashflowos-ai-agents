'use server'

import { revalidatePath } from 'next/cache'
import { supabase } from '@/lib/supabase'
import { requireUser, logActivity } from '@/lib/auth'
import { KPIS, KPI_KEYS } from '@/lib/kpi-defs'

// Save KPI targets for a year. Owner / Manager only (checked here, not just in the UI).
// entries: { metric, month (0 = yearly score target, 1-12 = monthly count target), target|null }
// A blank (null) target removes that cell.
export async function saveTargets(
  year: number,
  entries: { metric: string; month: number; target: number | null }[],
): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser(['owner', 'manager'])
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return { ok: false, message: 'Invalid year.' }
  const kinds = new Map(KPIS.map(k => [k.key, k.kind]))
  const upserts: any[] = []
  const deletes: { metric: string; month: number }[] = []
  for (const e of entries) {
    if (!KPI_KEYS.has(e.metric)) return { ok: false, message: `Unknown measure ${e.metric}.` }
    const kind = kinds.get(e.metric)
    if (kind === 'score' ? e.month !== 0 : !(Number.isInteger(e.month) && e.month >= 1 && e.month <= 12)) return { ok: false, message: 'Invalid month.' }
    if (e.target == null || Number.isNaN(e.target)) deletes.push({ metric: e.metric, month: e.month })
    else if (e.target < 0 || e.target > 1e7) return { ok: false, message: 'Targets must be between 0 and 10,000,000.' }
    else upserts.push({ year, month: e.month, metric: e.metric, target: e.target, updated_by: user.email, updated_at: new Date().toISOString() })
  }
  if (upserts.length) {
    const { error } = await supabase.from('kpi_targets').upsert(upserts, { onConflict: 'year,month,metric' })
    if (error) return { ok: false, message: error.message }
  }
  for (const d of deletes) await supabase.from('kpi_targets').delete().eq('year', year).eq('metric', d.metric).eq('month', d.month)
  await logActivity(user, 'kpi_targets_saved', { year, cells: upserts.length })
  revalidatePath('/targets')
  revalidatePath('/')
  return { ok: true, message: `Saved ${year} targets.` }
}
