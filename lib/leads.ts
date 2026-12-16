import 'server-only'
import { supabase } from './supabase'
import type { Rec } from './records'

// Leads are `records` rows with category='lead'. The advisor who keyed one in is
// meta.advisor (their Short Name, e.g. 'Amira'). Monthly lead targets per advisor
// live in the lead_targets table (supabase/lead-targets.sql).

export const LEAD_SOURCES = ['Walk-in', 'Phone call', 'Facebook', 'Instagram', 'TikTok', 'WhatsApp', 'Referral', 'Roadshow', 'Existing customer', 'Other'] as const

// Lead stages (owner, 16 Dec 2026): New → Contacted → Test drive → Order signed, plus Nurture and Lost.
// Older rows may still say 'appointment' (= test drive) or 'closed' (= order signed).
export const LEAD_STAGES2 = [
  { key: 'new', label: 'New' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'test_drive', label: 'Test drive' },
  { key: 'order', label: 'Order signed' },
  { key: 'nurture', label: 'Nurture' },
  { key: 'lost', label: 'Lost' },
] as const
export type LeadStage = (typeof LEAD_STAGES2)[number]['key']
export const LOST_REASONS = ['Loan rejected', 'Bought elsewhere', 'Price / budget', 'Changed mind', 'No stock / waiting too long', 'Cannot reach', 'Other'] as const
export const MODEL_CHOICES = ['Vios', 'Yaris', 'Yaris Cross', 'Cross', 'Veloz', 'Hilux', 'Others'] as const

/** Current stage of a lead (maps the old names). */
export const leadStage = (r: Rec): LeadStage => {
  const st = String(r.status || '').toLowerCase()
  if (st === 'appointment') return 'test_drive'
  if (st === 'closed' || st === 'done') return 'order'
  return (LEAD_STAGES2.some(x => x.key === st) ? st : 'new') as LeadStage
}
export const stageLabel = (k: string) => LEAD_STAGES2.find(x => x.key === k)?.label ?? k
/** Reached a test drive (or went further to an order). */
export const reachedTestDrive = (r: Rec) => ['test_drive', 'order'].includes(leadStage(r)) || r.meta?.test_drive === true
export const isOrderStage = (r: Rec) => leadStage(r) === 'order'

const CLOSED = ['closed', 'lost', 'done', 'order']

export const leadAdvisor = (r: Rec): string => String(r.meta?.advisor ?? '').trim()
export const isMyLead = (r: Rec, short: string) => r.category === 'lead' && leadAdvisor(r).toUpperCase() === short.toUpperCase()
export const isOpenLead = (r: Rec) => !CLOSED.includes((r.status || '').toLowerCase())

/** Malaysia-time month of the row's creation, 'YYYY-MM'. */
export const createdMonthMY = (r: Rec) => new Date(new Date(r.created_at).getTime() + 8 * 3600_000).toISOString().slice(0, 7)

/** Phone digits only, for duplicate checks (60 country code dropped). */
export const phoneKey = (p: unknown) => String(p ?? '').replace(/\D/g, '').replace(/^60/, '0')

/** Next follow-up state of an open lead. */
export function followUpState(r: Rec, today: string): 'overdue' | 'today' | 'later' | 'none' {
  if (!isOpenLead(r) || leadStage(r) === 'nurture') return 'none'
  if (!r.due_date) return 'none'
  return r.due_date < today ? 'overdue' : r.due_date === today ? 'today' : 'later'
}

/** Every advisor's lead target for one month: short name (upper-case) → target. */
export async function getLeadTargets(year: number, month: number): Promise<Map<string, number>> {
  const { data, error } = await supabase.from('lead_targets').select('short_name,target').eq('year', year).eq('month', month)
  if (error) {
    console.warn('[KKH] lead_targets:', error.message)
    return new Map()
  }
  return new Map((data ?? []).map((r: any) => [String(r.short_name).toUpperCase(), Number(r.target)]))
}

// ── Deal details (owner, 16 Dec 2026): what the SA records to help close the deal ──
// Stored in lead.meta.deal. Heat (Hot / Warm / Cold) is worked out from them.
export const PAYMENT = ['loan', 'cash'] as const
export const LOAN_CHECK = [
  { key: 'not_yet', label: 'Not checked yet' },
  { key: 'submitted', label: 'Submitted to bank' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
] as const
export const TIMELINE = [
  { key: 'this_month', label: 'This month' },
  { key: '1_3', label: '1–3 months' },
  { key: 'later', label: 'Later / not sure' },
] as const
export const OBJECTIONS = ['Price', 'Waiting time', 'Spouse / family to decide', 'Loan / instalment', 'Trade-in value', 'Comparing other brands', 'None'] as const

export type Deal = {
  variant?: string | null; colour?: string | null
  payment?: string | null; loan_check?: string | null; bank?: string | null
  trade_in?: string | null; budget?: string | null; timeline?: string | null
  td_date?: string | null; quote_date?: string | null; objection?: string | null; objection_note?: string | null
}
export const dealOf = (r: Rec): Deal => (r.meta?.deal && typeof r.meta.deal === 'object' ? r.meta.deal : {})

export type Heat = 'hot' | 'warm' | 'cold'
/** Hot = buying this month + test drive done + cash or loan submitted / approved.
 *  Warm = buying within 3 months, or test drive done. Cold = everything else.
 *  Closed leads (order / lost) have no heat. */
export function leadHeat(r: Rec): Heat | null {
  const st = leadStage(r)
  if (st === 'order' || st === 'lost') return null
  const d = dealOf(r)
  const td = !!d.td_date || reachedTestDrive(r)
  const moneyOk = d.payment === 'cash' || d.loan_check === 'approved' || d.loan_check === 'submitted'
  if (d.loan_check === 'rejected') return 'cold'
  if (d.timeline === 'this_month' && td && moneyOk) return 'hot'
  if (d.timeline === 'this_month' || d.timeline === '1_3' || td) return 'warm'
  return 'cold'
}
export const HEAT_LABEL: Record<Heat, string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold' }
/** Order signed but the RCO isn't in the STM export yet — link it once it arrives. */
export const rcoPending = (r: Rec) => leadStage(r) === 'order' && !r.meta?.rco_no
