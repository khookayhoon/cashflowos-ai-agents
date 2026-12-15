import 'server-only'
import { supabase } from './supabase'
import { getAdvisors } from './advisors'
import { getModelGroupMap } from './models'
import { groupOf } from './model-defs'
import { TSS_SHARE } from './sa-kpi-defs'

// Dashboard TSS figures — same rules as the TSS tab (lib/dealer/tss-rules.ts):
//   Sales-team packages that count (car registered the same year) ÷ cars sold
//   (by REGISTRATION date), YTD and MTD, by model group, strongest/weakest advisor.

export type TssLine = { name: string; tss: number; cars: number; pct: number | null }
export type TssSummary = {
  year: number
  target: number // %, e.g. 15
  ytd: { tss: number; cars: number; pct: number | null }
  mtd: { tss: number; cars: number; pct: number | null }
  serviceYtd: number
  byGroup: Record<string, { tss: number; tssMtd: number }>
  strongest: TssLine | null   // most TSS
  bestPct: TssLine | null     // best ratio
  weakestPct: TssLine | null  // worst ratio
  belowTarget: number         // advisors under the target ratio
  byAdvisor: Record<string, TssLine> // YTD per sales advisor (Short Name)
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null)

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

export async function getTssSummary(): Promise<TssSummary> {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
  const year = Number(today.slice(0, 4))
  const month = today.slice(0, 7)
  const [recs, sales, adv, map] = await Promise.all([
    all<{ meta: any }>((a, b) => supabase.from('records').select('meta').eq('category', 'tss').order('id').range(a, b)),
    all<{ reg_date: string | null; model_code: string | null; advisor_name: string | null; advisor_code: string | null }>((a, b) =>
      supabase.from('dealer_sales').select('reg_date,model_code,advisor_name,advisor_code').gte('reg_date', `${year}-01-01`).lte('reg_date', `${year}-12-31`).order('chassis_no').range(a, b)),
    getAdvisors(),
    getModelGroupMap(),
  ])

  // Month a package counts in: Sales = car's registration month (count_date); Service = paid date.
  const cd = (m: any) => String(m.count_date ?? m.or_date ?? '')
  const thisYear = recs.map(r => r.meta ?? {}).filter(m => cd(m).startsWith(String(year)) && m.counts)
  const salesTss = thisYear.filter(m => m.team === 'sales')
  const tssM = salesTss.filter(m => cd(m).startsWith(month)).length
  const carsM = sales.filter(s => (s.reg_date ?? '').startsWith(month)).length

  const byGroup: TssSummary['byGroup'] = {}
  for (const m of salesTss) {
    const g = groupOf(map, m.model_code)
    const v = (byGroup[g] ??= { tss: 0, tssMtd: 0 })
    v.tss++
    if (cd(m).startsWith(month)) v.tssMtd++
  }

  // Advisors (Master Reference role "Sales Advisor") who sold cars this year.
  const isAdvisor = (n: string) => /advisor/i.test(adv.byShort.get(n.toUpperCase())?.role ?? '')
  const lines = new Map<string, { tss: number; cars: number }>()
  for (const s of sales) {
    const n = adv.short(s.advisor_name, s.advisor_code)
    if (!isAdvisor(n)) continue
    const l = lines.get(n) ?? { tss: 0, cars: 0 }
    l.cars++
    lines.set(n, l)
  }
  for (const m of salesTss) {
    const l = lines.get(String(m.advisor ?? ''))
    if (l) l.tss++
  }
  const ranked: TssLine[] = [...lines].filter(([, l]) => l.cars > 0).map(([name, l]) => ({ name, ...l, pct: pct(l.tss, l.cars) }))
  const by = (cmp: (a: TssLine, b: TssLine) => number) => [...ranked].sort(cmp)[0] ?? null

  return {
    year,
    target: Math.round(TSS_SHARE * 100),
    ytd: { tss: salesTss.length, cars: sales.length, pct: pct(salesTss.length, sales.length) },
    mtd: { tss: tssM, cars: carsM, pct: pct(tssM, carsM) },
    serviceYtd: thisYear.filter(m => m.team === 'service').length,
    byGroup,
    strongest: by((a, b) => b.tss - a.tss || (b.pct ?? 0) - (a.pct ?? 0)),
    bestPct: by((a, b) => (b.pct ?? 0) - (a.pct ?? 0) || b.tss - a.tss),
    weakestPct: by((a, b) => (a.pct ?? 0) - (b.pct ?? 0) || a.tss - b.tss),
    belowTarget: ranked.filter(l => (l.pct ?? 0) < TSS_SHARE * 100).length,
    byAdvisor: Object.fromEntries(ranked.map(l => [l.name, l])),
  }
}
