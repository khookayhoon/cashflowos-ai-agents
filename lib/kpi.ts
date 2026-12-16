import 'server-only'
import { supabase } from './supabase'
import { KPIS, type KpiDef } from './kpi-defs'
import { getSsiSummary } from './ssi'
import { getJpjRegistered } from './jpj'

// Builds the Dashboard KPI scorecard for a year (Malaysia time, up to this month).

export type KpiCard = KpiDef & {
  hasTarget: boolean
  hasActual: boolean
  target: number | null        // count: YTD target (Jan..this month); score: yearly target
  annualTarget: number | null  // count only
  actual: number | null        // count: YTD sum; score: YTD average
  latest: { month: number; value: number } | null // score only
  pct: number | null           // count: actual / YTD target × 100
  gapPoints: number | null     // score: YTD average − target
  latestGap: number | null     // score: latest − target
  oapTotal?: number | null     // sales only: full-year OAP from the OAP tab
  extra?: ScoreExtra           // SSI / NPS: YTD previous month + detractors
  onTrack: boolean | null
}

export function nowMY() {
  const d = new Date(Date.now() + 8 * 3600_000)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
}

async function ytdVehicleSales(year: number, month: number): Promise<number[]> {
  // monthly counts of cars sold, Jan..month — a sale counts in the month the car was REGISTERED
  const out = Array(12).fill(0) as number[]
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('dealer_sales').select('reg_date')
      .gte('reg_date', `${year}-01-01`).lte('reg_date', `${year}-12-31`)
      .range(from, from + 999)
    if (error || !data) break
    for (const r of data) if (r.reg_date) out[Number(String(r.reg_date).slice(5, 7)) - 1]++
    if (data.length < 1000) break
  }
  // STM "JPJ Reg" = Y, not in the Sales Register yet → registered today.
  if (year === nowMY().year) for (const j of await getJpjRegistered().catch(() => [])) out[Number(j.reg_date.slice(5, 7)) - 1]++
  return out.slice(0, month)
}

export type SalesSummary = {
  ytd: number; oap: number | null; mtd: number; mtdTarget: number | null
  expectedToday: number | null // month target × days passed ÷ days in month
  day: number; daysInMonth: number
  openOrders: number; matchedOrders: number // bookings in hand (RCO not invoiced) and those already matched to a car
}

export type ScoreExtra = { prev: { month: number; value: number | null } | null; detractors: number | null }

export async function getScorecard(year = nowMY().year): Promise<{ year: number; month: number; cards: KpiCard[]; sales: SalesSummary }> {
  const now = nowMY()
  const month = year < now.year ? 12 : now.month
  const [{ data: outlet }, { data: oapRows }, { data: actuals }, salesByMonth] = await Promise.all([
    supabase.from('outlet_targets').select('*').eq('year', year),
    supabase.from('oap_targets').select('oap').eq('year', year),
    supabase.from('kpi_actuals').select('month,metric,value').eq('year', year).lte('month', month),
    ytdVehicleSales(year, month),
  ])
  // Outlet tab columns → scorecard measures (one target per month; blank = not set).
  const COL: Record<string, string> = { oap_sales: 'sales', tss: 'tss', ins_1st: 'ins_1st', ins_sub: 'ins_sub', outlet_ssi: 'ssi_outlet', sa_ssi: 'ssi_sa', outlet_nps: 'nps' }
  const t: { month: number; metric: string; target: number }[] = []
  for (const r of (outlet ?? []) as any[]) for (const [metric, col] of Object.entries(COL)) if (r[col] != null) t.push({ month: r.month, metric, target: Number(r[col]) })
  const oapTotal = (oapRows ?? []).reduce((s, r: any) => s + Number(r.oap || 0), 0) || null
  const a = actuals ?? []

  const cards = KPIS.map((def): KpiCard => {
    const base: KpiCard = { ...def, hasTarget: false, hasActual: false, target: null, annualTarget: null, actual: null, latest: null, pct: null, gapPoints: null, latestGap: null, onTrack: null }
    if (def.kind === 'count') {
      const monthly = t.filter(r => r.metric === def.key && r.month >= 1)
      const annual = monthly.reduce((s, r) => s + Number(r.target), 0)
      const ytdTarget = monthly.filter(r => r.month <= month).reduce((s, r) => s + Number(r.target), 0)
      let actual: number | null
      if (def.key === 'oap_sales') actual = salesByMonth.reduce((s, n) => s + n, 0)
      else {
        const rows = a.filter(r => r.metric === def.key)
        actual = rows.length ? rows.reduce((s, r) => s + Number(r.value), 0) : null
      }
      const hasTarget = monthly.length > 0 && ytdTarget > 0
      const pct = hasTarget && actual != null ? Math.round((actual / ytdTarget) * 1000) / 10 : null
      return { ...base, hasTarget, hasActual: actual != null, target: hasTarget ? ytdTarget : null, annualTarget: monthly.length ? annual : null, actual, pct, onTrack: pct == null ? null : pct >= 100, oapTotal: def.key === 'oap_sales' ? oapTotal : undefined }
    }
    // score
    // Score target = average of the monthly targets set so far this year.
    const set = t.filter(r => r.metric === def.key && r.month >= 1 && r.month <= month)
    const tg = set.length ? { target: Math.round((set.reduce((s, r) => s + r.target, 0) / set.length) * 10) / 10 } : null
    const rows = a.filter(r => r.metric === def.key).sort((x, y) => x.month - y.month)
    const avg = rows.length ? Math.round((rows.reduce((s, r) => s + Number(r.value), 0) / rows.length) * 10) / 10 : null
    const last = rows.length ? { month: rows[rows.length - 1].month, value: Number(rows[rows.length - 1].value) } : null
    const target = tg ? Number(tg.target) : null
    const gap = target != null && avg != null ? Math.round((avg - target) * 10) / 10 : null
    const latestGap = target != null && last ? Math.round((last.value - target) * 10) / 10 : null
    return { ...base, hasTarget: target != null, hasActual: avg != null, target, actual: avg, latest: last, gapPoints: gap, latestGap, onTrack: gap == null ? null : gap >= 0 }
  })
  // SSI / NPS come from the Toyota SSI export (lib/ssi.ts): YTD is response-weighted and the
  // "latest" is the newest registration month that is no longer filling.
  const ssi = year === now.year ? await getSsiSummary().catch(() => null) : null
  const fromSsi: Record<string, 'ssi' | 'sa' | 'nps'> = { outlet_ssi: 'ssi', sa_ssi: 'sa', outlet_nps: 'nps' }
  const out = cards.map(c => {
    const k = fromSsi[c.key]
    if (!k || !ssi?.hasData) return c
    const actual = ssi.ytd[k]
    const target = c.target ?? ssi.targets[k] // sheet first, else the SSI 90 / NPS 85 defaults
    const latest = ssi.latest && ssi.latest[k] != null ? { month: ssi.latest.month, value: ssi.latest[k] as number } : null
    const gap = target != null && actual != null ? Math.round((actual - target) * 100) / 100 : null
    const latestGap = target != null && latest ? Math.round((latest.value - target) * 100) / 100 : null
    const prevV = ssi.prevYtd ? (ssi.prevYtd[k] as number | null) : null
    const extra: ScoreExtra = { prev: ssi.prevYtd ? { month: ssi.prevYtd.month, value: prevV } : null, detractors: k === 'nps' ? ssi.ytd.detractors : null }
    return { ...c, extra, hasTarget: target != null, target, hasActual: actual != null, actual, latest, gapPoints: gap, latestGap, onTrack: gap == null ? null : gap >= 0, source: `Toyota SSI export · ${ssi.ytd.n} surveys` }
  })
  // Sales boxes: YTD vs full-year OAP, and this month's sales (by registration) vs the month's Hiewa target.
  const mtdT = t.find(r => r.metric === 'oap_sales' && r.month === month)
  const d = new Date(Date.now() + 8 * 3600_000)
  const day = year < now.year ? 31 : d.getUTCDate()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const [{ count: openOrders }, { count: matchedOrders }] = await Promise.all([
    supabase.from('dealer_orders').select('rco_no', { count: 'exact', head: true }).eq('active', true),
    supabase.from('dealer_orders').select('rco_no', { count: 'exact', head: true }).eq('active', true).not('matched_chassis', 'is', null),
  ])
  const sales: SalesSummary = {
    ytd: salesByMonth.reduce((s, n) => s + n, 0), oap: oapTotal, mtd: salesByMonth[month - 1] ?? 0, mtdTarget: mtdT ? mtdT.target : null,
    expectedToday: mtdT ? Math.round((mtdT.target * Math.min(day, daysInMonth)) / daysInMonth) : null,
    day: Math.min(day, daysInMonth), daysInMonth, openOrders: openOrders ?? 0, matchedOrders: matchedOrders ?? 0,
  }
  return { year, month, cards: out, sales }
}

export async function getSheetTargets(year: number) {
  const [o, p, s] = await Promise.all([
    supabase.from('outlet_targets').select('*').eq('year', year).order('month'),
    supabase.from('oap_targets').select('*').eq('year', year).order('oap', { ascending: false }),
    supabase.from('sa_targets').select('*').eq('year', year).order('month'),
  ])
  return { outlet: (o.data ?? []) as any[], oap: (p.data ?? []) as any[], sa: (s.data ?? []) as any[], salesByMonth: await ytdVehicleSales(year, 12) }
}
