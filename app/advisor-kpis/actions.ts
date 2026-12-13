'use server'

// Advisor KPIs grid: Owner / Manager / Admin key in one advisor's figure for one month.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { SA_KPI_KEYS } from '@/lib/sa-kpi-defs'

export async function setSaKpi(input: { shortName: string; year: number; month: number; metric: string; value: string }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser(['owner', 'manager', 'admin'])
  const adv = await getAdvisors()
  const short = String(input?.shortName ?? '').trim()
  if (!adv.list.some(a => a.short_name === short)) return { ok: false, message: 'Unknown advisor.' }
  const metric = String(input?.metric ?? '')
  if (!SA_KPI_KEYS.has(metric)) return { ok: false, message: 'Unknown field.' }
  const year = Number(input?.year), month = Number(input?.month)
  if (!Number.isInteger(year) || year < 2020 || !Number.isInteger(month) || month < 1 || month > 12) return { ok: false, message: 'Bad month.' }

  const raw = String(input?.value ?? '').trim()
  const key = { year, month, short_name: short, metric }
  if (raw === '') {
    const { error } = await supabase.from('sa_kpi').delete().match(key)
    if (error) return { ok: false, message: 'Could not clear: ' + error.message }
  } else {
    const value = Number(raw)
    if (!Number.isFinite(value) || value < -100 || value > 100000) return { ok: false, message: 'Key in a number.' }
    const { error } = await supabase.from('sa_kpi').upsert(
      { ...key, value, updated_by: user.email, updated_at: new Date().toISOString() },
      { onConflict: 'year,month,short_name,metric' },
    )
    if (error) return { ok: false, message: 'Could not save: ' + error.message }
  }
  await logActivity(user, 'sa_kpi_set', { ...key, value: raw || null })
  revalidatePath('/')
  revalidatePath('/advisor-kpis')
  return { ok: true, message: 'Saved.' }
}
