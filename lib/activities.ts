// Activities / marketing — the top of the owner's funnel:
//   activities → leads → orders (+ stock) → sales (registration).
// Stored in `records` (category 'activity'); a lead links to the activity it came from
// through lead.meta.activity_id. Keyed in from the app (owner's decision, 16 Dec 2026).

import type { Rec } from './records'

export const ACTIVITY_TYPES = [
  { key: 'roadshow', label: 'Roadshow / mall display', purpose: 'New leads from walk-by traffic' },
  { key: 'showroom', label: 'Showroom event / test-drive day', purpose: 'Turn leads into test drives and orders' },
  { key: 'social', label: 'Social media / online ads', purpose: 'Steady lead flow every week' },
  { key: 'canvassing', label: 'Canvassing / fleet & corporate', purpose: 'Bulk and fleet orders' },
  { key: 'database', label: 'Customer database campaign', purpose: 'Trade-up sales from existing customers' },
  { key: 'referral', label: 'Referral programme', purpose: 'Cheap, high-quality leads' },
  { key: 'community', label: 'Community / partner booth', purpose: 'Group leads with trust built in' },
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]['key']
export const typeLabel = (k: string | null | undefined) => ACTIVITY_TYPES.find(t => t.key === k)?.label ?? 'Other'
export const isActivityType = (k: unknown): k is ActivityType => ACTIVITY_TYPES.some(t => t.key === k)

export const ACTIVITY_STATUSES = ['planned', 'done', 'cancelled'] as const
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number]

export type Activity = {
  id: number
  name: string
  type: ActivityType | 'other'
  date: string | null      // start date (YYYY-MM-DD)
  end: string | null       // last day (multi-day roadshows)
  place: string | null
  sa: string | null        // SA in charge (Short Name)
  models: string[]         // model groups pushed
  budget: number | null
  cost: number | null      // actual spend
  status: ActivityStatus
  notes: string | null
}

export function toActivity(r: Rec): Activity {
  const m = r.meta ?? {}
  const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  const st = String(r.status || 'planned').toLowerCase()
  return {
    id: r.id,
    name: r.title,
    type: isActivityType(m.type) ? m.type : 'other',
    date: r.due_date ?? null,
    end: m.end ?? null,
    place: m.place ?? null,
    sa: m.sa ?? null,
    models: Array.isArray(m.models) ? m.models.map(String) : [],
    budget: num(m.budget),
    cost: num(m.cost),
    status: (ACTIVITY_STATUSES as readonly string[]).includes(st) ? (st as ActivityStatus) : 'planned',
    notes: r.notes ?? null,
  }
}

/** Lead → the activity it came from (set on the lead form). */
export const leadActivityId = (r: Rec): number | null => {
  const v = Number(r.meta?.activity_id)
  return Number.isInteger(v) && v > 0 ? v : null
}

// Test drive = lead reached 'test_drive' (or the old 'appointment') or further; order = 'order' (old 'closed').
export const isTestDrive = (r: Rec) => ['appointment', 'closed', 'test_drive', 'order'].includes(String(r.status || '').toLowerCase()) || r.meta?.test_drive === true
export const isOrderLead = (r: Rec) => ['closed', 'order'].includes(String(r.status || '').toLowerCase())

// Targets worked back from the sales target (agreed 16 Dec 2026):
//   leads needed = order target ÷ lead-to-order rate (starts at 20%; the app's real rate once
//   2 full months have ≥ 30 leads) · per SA = leads ÷ active SAs ·
//   outlet activities: 2 roadshows + 2 showroom events + weekly social posts ·
//   each SA: 1 canvassing / database session a week.
export const START_LEAD_RATE = 0.2
export const OUTLET_ACTIVITY_RULE = { roadshow: 2, showroom: 2, socialPerWeek: 1, saSessionsPerWeek: 1 }

/** Activities a new lead can be linked to: not cancelled, from 60 days ago up to 14 days ahead. */
export function activityChoices(records: Rec[]): { id: number; label: string }[] {
  const now = Date.now() + 8 * 3600_000
  const from = new Date(now - 60 * 86400_000).toISOString().slice(0, 10)
  const to = new Date(now + 14 * 86400_000).toISOString().slice(0, 10)
  return records
    .filter(r => r.category === 'activity')
    .map(toActivity)
    .filter(a => a.status !== 'cancelled' && !!a.date && (a.end ?? a.date) >= from && a.date <= to)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .map(a => ({ id: a.id, label: `${a.date!.slice(8, 10)}/${a.date!.slice(5, 7)} · ${a.name}` }))
}

/** Lead plan for a month (shared by Activities and Leads):
 *  rate = real lead → order rate over the last 2 full months when they have ≥ 30 leads, else 20%;
 *  leadsNeeded = order target ÷ rate; perSa = leadsNeeded ÷ active SAs. */
export function leadPlan(records: Rec[], orderTarget: number | null, saCount: number, thisMonth: string) {
  const back = (n: number) => { const [y, m] = thisMonth.split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7) }
  const prev2 = [back(2), back(1)]
  const monthOf = (r: Rec) => new Date(new Date(r.created_at).getTime() + 8 * 3600_000).toISOString().slice(0, 7)
  const recent = records.filter(r => r.category === 'lead' && prev2.includes(monthOf(r)))
  const realRate = recent.length >= 30 ? recent.filter(isOrderLead).length / recent.length : null
  const rate = realRate ?? START_LEAD_RATE
  const leadsNeeded = orderTarget != null && rate > 0 ? Math.round(orderTarget / rate) : null
  const perSa = leadsNeeded != null && saCount ? Math.round(leadsNeeded / saCount) : null
  return { prev2, recent: recent.length, recentOrders: recent.filter(isOrderLead).length, realRate, rate, leadsNeeded, perSa }
}
