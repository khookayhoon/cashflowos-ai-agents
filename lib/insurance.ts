import 'server-only'
// Insurance Renewal tab (owner, 25 Dec 2026). Rules (owner, 18 + 25 Dec 2026):
//   • Every policy's END DATE = its expiry; the month it falls in is that month's renewal target.
//     1st-year target = cars we sold (Toyota VD120R1, by chassis);
//     repeat target   = policies renewed through us before (Toyota VD130R1, by reg no).
//   • Renewed = BOTH: the SA / office marks it in KKH OS AND a later Toyota VD130R1 report shows the
//     same reg no renewed (inception around the old end date).
//   • Who follows up: 1st year → the SA who sold the car; repeat → whoever renewed it last time
//     (an SA who has left, or OFFICE → Office).
//   • Due from 60 days before the end date; red at 30 days or less.
import { supabase } from './supabase'
import { getAdvisors } from './advisors'
import { sameAdvisor, todayKL } from './dealer/data'
import { can } from './roles'
import type { SessionUser } from './session-core'

export const DUE_DAYS = 60
export const URGENT_DAYS = 30

export type InsStatus = 'renewed' | 'toyota' | 'marked' | 'not_renewing' | 'open'
export type InsRow = {
  key: string
  report: 'first' | 'renewal'
  customer: string | null
  chassis: string | null
  reg: string | null
  model: string | null
  insurer: string | null
  coverNote: string | null
  inception: string | null
  end: string
  month: string // 'YYYY-MM' of end
  days: number // end − today
  sa: string // Short Name (or 'Office')
  saFull: string | null
  status: InsStatus
  renewedOn: string | null // Toyota: new inception date
  follow: { outcome: string; insurer: string | null; cover_note: string | null; premium: number | null; reason: string | null; by_name: string | null; updated_at: string } | null
}

async function all<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await q(a, a + 999)
    if (error) return { rows, error: error.message }
    rows.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return { rows, error: null }
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400_000)

export async function getInsurance(user: SessionUser): Promise<{ rows: InsRow[]; today: string; missing: boolean; months: string[] }> {
  const today = todayKL()
  const [pol, fol, sales, adv] = await Promise.all([
    all<any>((a, b) => supabase.from('insurance_policies').select('policy_key,report,report_month,chassis_no,reg_no,customer_name,cover_note,inception_date,end_date,insurer,handler').order('policy_key').range(a, b)),
    all<any>((a, b) => supabase.from('insurance_followups').select('*').order('policy_key').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_sales').select('chassis_no,reg_no,model_code,advisor_name,advisor_code').order('chassis_no').range(a, b)),
    getAdvisors(),
  ])
  if (pol.error) return { rows: [], today, missing: true, months: [] }
  const saleBy = new Map(sales.rows.map(s => [String(s.chassis_no).toUpperCase(), s]))
  const followBy = new Map(fol.rows.map(f => [f.policy_key as string, f]))
  // Renewals Toyota recorded, by reg no → their inception dates.
  const renewals = new Map<string, { key: string; inception: string }[]>()
  const regKey = (r: string | null | undefined) => (r ?? '').toUpperCase().replace(/\s+/g, '')
  for (const p of pol.rows) if (p.report === 'renewal' && p.reg_no && p.inception_date) {
    const k = regKey(p.reg_no)
    renewals.set(k, [...(renewals.get(k) ?? []), { key: p.policy_key, inception: p.inception_date }])
  }
  const ownerOf = (full: string | null | undefined, code?: string | null): { sa: string; full: string | null } => {
    const f = (full ?? '').trim()
    if (!f || /^office$/i.test(f)) return { sa: 'Office', full: null }
    const short = adv.short(f, code)
    const a = adv.byShort.get(short.toUpperCase())
    if (a && !a.active) return { sa: 'Office', full: null } // left the company → the office follows up
    return { sa: short, full: a?.full_name ?? f }
  }
  const seeAll = can.seeAllDealerData(user.role)
  const rows: InsRow[] = []
  for (const p of pol.rows) {
    const sale = p.chassis_no ? saleBy.get(String(p.chassis_no).toUpperCase()) : undefined
    const reg = p.report === 'renewal' ? p.reg_no : sale?.reg_no ?? null
    const own = p.report === 'first' ? ownerOf(sale?.advisor_name, sale?.advisor_code) : ownerOf(p.handler)
    if (!seeAll && !(sameAdvisor(own.full, user.advisor_name) || sameAdvisor(own.sa, user.advisor_name))) continue
    // Toyota shows it renewed: a renewal of the same reg no starting within ~2 months of the old end date.
    const hit = reg ? (renewals.get(regKey(reg)) ?? []).find(x => x.key !== p.policy_key && Math.abs(dayDiff(x.inception, p.end_date)) <= 60) : undefined
    const f = followBy.get(p.policy_key) ?? null
    const status: InsStatus = f?.outcome === 'not_renewing' ? 'not_renewing'
      : f?.outcome === 'renewed' && hit ? 'renewed'
      : f?.outcome === 'renewed' ? 'marked'
      : hit ? 'toyota' : 'open'
    rows.push({
      key: p.policy_key, report: p.report, customer: p.customer_name, chassis: p.chassis_no, reg,
      model: sale?.model_code ?? null, insurer: p.insurer, coverNote: p.cover_note, inception: p.inception_date,
      end: p.end_date, month: String(p.end_date).slice(0, 7), days: dayDiff(p.end_date, today),
      sa: own.sa, saFull: own.full, status, renewedOn: hit?.inception ?? null,
      follow: f ? { outcome: f.outcome, insurer: f.insurer, cover_note: f.cover_note, premium: f.premium == null ? null : Number(f.premium), reason: f.reason, by_name: f.by_name, updated_at: f.updated_at } : null,
    })
  }
  rows.sort((a, b) => a.end.localeCompare(b.end) || String(a.customer).localeCompare(String(b.customer)))
  return { rows, today, missing: false, months: [...new Set(rows.map(r => r.month))].sort() }
}

/** Can this user mark this policy? Management: any. An SA: only the ones they follow up. */
export async function insuranceOwnerOk(user: SessionUser, policyKey: string): Promise<boolean> {
  if (can.seeAllDealerData(user.role)) return true
  const { rows } = await getInsurance(user)
  return rows.some(r => r.key === policyKey)
}
