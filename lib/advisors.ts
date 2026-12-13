import 'server-only'
import { cache } from 'react'
import { supabase } from './supabase'

// Advisors from the Master Reference sheet. The Short Name (Simone, Paris…) is
// what KKH OS shows everywhere; dealer exports carry the full name / Toyota ID.
export type Advisor = { short_name: string; full_name: string | null; toyota_id: string | null; active: boolean; role: string | null; productivity_target: number | null }

export const getAdvisors = cache(async () => {
  const { data } = await supabase.from('dealer_advisors').select('short_name,full_name,toyota_id,active,role,productivity_target').order('short_name')
  const list = (data ?? []) as Advisor[]
  const byFull = new Map<string, string>()
  const byId = new Map<string, string>()
  const byShort = new Map<string, Advisor>()
  for (const a of list) {
    if (a.full_name) byFull.set(a.full_name.trim().toUpperCase(), a.short_name)
    if (a.toyota_id) byId.set(String(a.toyota_id).trim(), a.short_name)
    byShort.set(a.short_name.toUpperCase(), a)
  }
  // Short Name for a full name (or Toyota ID); falls back to what we were given.
  const short = (fullName: string | null | undefined, toyotaId?: string | null): string => {
    if (toyotaId && byId.has(String(toyotaId).trim())) return byId.get(String(toyotaId).trim())!
    const f = (fullName ?? '').trim()
    if (!f) return '—'
    return byFull.get(f.toUpperCase()) ?? f
  }
  return { list, short, byShort, fullOf: (shortName: string) => byShort.get(shortName.toUpperCase())?.full_name ?? null }
})
