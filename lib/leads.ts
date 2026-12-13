import 'server-only'
import { supabase } from './supabase'
import type { Rec } from './records'

// Leads are `records` rows with category='lead'. The advisor who keyed one in is
// meta.advisor (their Short Name, e.g. 'Amira'). Monthly lead targets per advisor
// live in the lead_targets table (supabase/lead-targets.sql).

export const LEAD_SOURCES = ['Walk-in', 'Phone call', 'Facebook', 'Instagram', 'TikTok', 'WhatsApp', 'Referral', 'Roadshow', 'Existing customer', 'Other'] as const

const CLOSED = ['closed', 'lost', 'done']

export const leadAdvisor = (r: Rec): string => String(r.meta?.advisor ?? '').trim()
export const isMyLead = (r: Rec, short: string) => r.category === 'lead' && leadAdvisor(r).toUpperCase() === short.toUpperCase()
export const isOpenLead = (r: Rec) => !CLOSED.includes((r.status || '').toLowerCase())

/** Malaysia-time month of the row's creation, 'YYYY-MM'. */
export const createdMonthMY = (r: Rec) => new Date(new Date(r.created_at).getTime() + 8 * 3600_000).toISOString().slice(0, 7)

/** Every advisor's lead target for one month: short name (upper-case) → target. */
export async function getLeadTargets(year: number, month: number): Promise<Map<string, number>> {
  const { data, error } = await supabase.from('lead_targets').select('short_name,target').eq('year', year).eq('month', month)
  if (error) {
    console.warn('[KKH] lead_targets:', error.message)
    return new Map()
  }
  return new Map((data ?? []).map((r: any) => [String(r.short_name).toUpperCase(), Number(r.target)]))
}
