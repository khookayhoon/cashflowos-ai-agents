import 'server-only'
import { supabase } from './supabase'

// Toyota Sales SSI & NPS — read from what the Drive sync stored (records 'ssi' + 'ssi_snapshot').
// Rules agreed with the Owner (15 Dec 2026):
//   • a survey counts in the month the CAR was registered (like car sales and TSS)
//   • Outlet SSI = average Toyota 'SSI Scoring'; SA SSI = average Toyota 'SA Scoring'
//   • NPS = % promoters (9–10) − % detractors (0–6)
//   • every export is a dated snapshot; the newest one is the truth, the previous one gives "since last export"

export type SsiRow = {
  record_id: string
  recorded_at: string | null
  reg_date: string | null
  reg_no: string | null
  model_series: string | null
  staff_id: string | null
  staff_name: string | null
  advisor: string | null
  advisor_short: string | null
  customer: string | null
  ssi: number | null
  sa: number | null
  nps: number | null
  nps_group: string | null
  answers: Record<string, string | null>
  comment: string | null
  comment_en: string | null
  sentiment: string | null
  topics: string | null
}
export type Score = { n: number; ssi: number | null; sa: number | null; nps: number | null; promoters: number; passives: number; detractors: number }
export type Snapshot = { exported_at: string | null; last_reg: string | null; n: number; ssi: number | null; sa: number | null; nps: number | null; file: string }

// SSI, SA SSI and NPS are shown to 2 decimal places.
const r1 = (x: number) => Math.round(x * 100) / 100

export const SSI_TARGET = 90 // Toyota IOC: TCSS SSI 90%
export const NPS_TARGET = 85 // KKH own Sales NPS target (Toyota: to be determined in 2027)

export function score(rows: SsiRow[]): Score {
  const n = rows.length
  const avg = (k: 'ssi' | 'sa') => {
    const v = rows.map(r => r[k]).filter((x): x is number => x != null)
    return v.length ? r1(v.reduce((s, x) => s + x, 0) / v.length) : null
  }
  const promoters = rows.filter(r => (r.nps ?? -1) >= 9).length
  const detractors = rows.filter(r => r.nps != null && r.nps <= 6).length
  return { n, ssi: avg('ssi'), sa: avg('sa'), nps: n ? r1(((promoters - detractors) / n) * 100) : null, promoters, passives: n - promoters - detractors, detractors }
}

/** Survey questions (Toyota Sales SSI) and the weight each carries in 'SSI Scoring' (reverse-engineered from the export). */
export const SSI_QUESTIONS: { key: string; label: string; weight: number | null }[] = [
  { key: 'q1', label: 'Personally involved from first visit to delivery', weight: null },
  { key: 'q3', label: 'Offered a test drive', weight: 10 },
  { key: 'q4', label: 'Showroom environment & cleanliness', weight: 15 },
  { key: 'q5', label: 'SA courtesy & professionalism', weight: 20 },
  { key: 'q6', label: 'Clear explanation of features, pricing, process', weight: 25 },
  { key: 'q7', label: 'Briefed on Toyota My App & loyalty points', weight: 10 },
  { key: 'q8', label: 'Delivered in good condition & as promised', weight: 20 },
]

async function all<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await q(a, a + 999)
    if (error || !data) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

export const todayMY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())

/** A registration month is still "filling" until ~2 weeks after it ends (surveys arrive ~1 week after delivery). */
export function stillFilling(ym: string, today = todayMY()): boolean {
  const [y, m] = ym.split('-').map(Number)
  const endPlus14 = new Date(Date.UTC(y, m, 14)).toISOString().slice(0, 10) // 14th of the following month
  return today < endPlus14
}

export async function getSsiData() {
  const today = todayMY()
  const year = Number(today.slice(0, 4))
  const [resp, snaps, { data: outlet }] = await Promise.all([
    all<{ meta: any }>((a, b) => supabase.from('records').select('meta').eq('category', 'ssi').order('id').range(a, b)),
    all<{ meta: any }>((a, b) => supabase.from('records').select('meta').eq('category', 'ssi_snapshot').order('id').range(a, b)),
    supabase.from('outlet_targets').select('month,ssi_outlet,ssi_sa,nps').eq('year', year),
  ])
  const rows: SsiRow[] = resp.map(r => r.meta).filter(Boolean)
  const snapshots: Snapshot[] = snaps.map(r => r.meta).filter(Boolean).sort((a, b) => String(a.exported_at).localeCompare(String(b.exported_at)))
  // Score targets = average of the monthly targets set so far this year (Targets & Commitments, Outlet tab).
  const month = Number(today.slice(5, 7))
  const tgt = (k: string) => {
    const v = (outlet ?? []).filter((r: any) => r.month >= 1 && r.month <= month && r[k] != null).map((r: any) => Number(r[k]))
    return v.length ? r1(v.reduce((s, x) => s + x, 0) / v.length) : null
  }
  // Defaults when the Targets sheet has none: SSI 90 (Toyota IOC UMWT-CRD-2026-001, 20 May 2026 —
  // applies to Outlet SSI and SA SSI) and NPS 85 (Owner's own target; Toyota sets Sales NPS from 2027).
  return {
    today, year, month: today.slice(0, 7), rows, snapshots,
    targets: { ssi: tgt('ssi_outlet') ?? SSI_TARGET, sa: tgt('ssi_sa') ?? SSI_TARGET, nps: tgt('nps') ?? NPS_TARGET },
  }
}

/** Dashboard KPI figures: YTD (response-weighted) + latest complete registration month. */
export async function getSsiSummary() {
  const d = await getSsiData()
  const ytdRows = d.rows.filter(r => String(r.reg_date ?? '').startsWith(String(d.year)))
  const months = [...new Set(ytdRows.map(r => String(r.reg_date).slice(0, 7)))].sort()
  const latestMonth = [...months].reverse().find(m => !stillFilling(m, d.today)) ?? months[months.length - 1] ?? null
  // YTD up to the previous registration month (e.g. YTD Nov) vs YTD now (YTD Dec).
  const curMonth = months[months.length - 1] ?? null
  const prevMonth = months.length > 1 ? months[months.length - 2] : null
  return {
    ytd: score(ytdRows),
    ytdMonth: curMonth ? Number(curMonth.slice(5, 7)) : null,
    prevYtd: prevMonth ? { month: Number(prevMonth.slice(5, 7)), ...score(ytdRows.filter(r => String(r.reg_date).slice(0, 7) <= prevMonth)) } : null,
    latest: latestMonth ? { month: Number(latestMonth.slice(5, 7)), ...score(ytdRows.filter(r => String(r.reg_date).startsWith(latestMonth))) } : null,
    targets: d.targets,
    hasData: ytdRows.length > 0,
  }
}

/** YTD SA SSI and NPS per advisor (Short Name) — for the Dashboard commitments board. */
export async function getSsiByAdvisor(): Promise<Record<string, Score>> {
  const d = await getSsiData()
  const ytd = d.rows.filter(r => String(r.reg_date ?? '').startsWith(String(d.year)))
  const names = [...new Set(ytd.map(r => r.advisor_short).filter(Boolean) as string[])]
  return Object.fromEntries(names.map(n => [n, score(ytd.filter(r => r.advisor_short === n))]))
}
