import 'server-only'
import { supabase } from './supabase'
import { getRecords, type Rec } from './records'
import { getAdvisors } from './advisors'
import { getSituation, type Situation } from './situation'
import { getForecastBoth } from './firm-forecast'
import { getStockList } from './dealer/stock-list'
import { getVariantClearance, type VariantRow } from './dealer/stock-variants'
import { leadPlan, OUTLET_ACTIVITY_RULE, toActivity } from './activities'
import {
  completeness, createdMonthMY, daysSinceApproval, followUpState, keyedOn, leadAdvisor, leadStage, loanApprovedNoOrder, reachedTestDrive,
} from './leads'
import type { SessionUser } from './session-core'

// Management dashboard (owner, 16 Dec 2026): "Needs you today" strip, "Process this month" card,
// firm forecast for the MTD card, slowest variant per model, PROCESS tab per SA.

export type DashProcess = {
  attention: { sos: number; stockReq: number; loanAtRisk: number; overdue: number; cancelNoReason: number; pds: number; lsvm: number }
  process: {
    activities: number; activityTarget: number
    leads: number; leadsNeeded: number | null; testDrives: number
    orders: number; orderHiewa: number | null; orderToyota: number | null
    firm: number; salesHiewa: number | null; registered: number; noDate: number
    leadFirstPct: number | null; completeness: number | null
  }
  slowest: Record<string, VariantRow>
  disb: { waitingRm: number; waitingCars: number; overdue: number; notSubmitted: number }
  bySa: Record<string, { leads: number; leadTarget: number | null; overdue: number; leadFirstPct: number | null; completeness: number | null; sos: number; noDate: number }>
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)

export async function getDashProcess(user: SessionUser): Promise<DashProcess> {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const weeks = Math.round(new Date(Date.UTC(y, m, 0)).getUTCDate() / 7)
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`

  const [records, adv, situation, stock, outlet, cancelled, reasons, stockReq] = await Promise.all([
    getRecords(),
    getAdvisors(),
    getSituation().catch(e => { console.error('[KKH] dash situation:', e); return null as Situation | null }),
    getStockList(user).catch(() => null),
    supabase.from('outlet_targets').select('*').eq('year', y).eq('month', m).maybeSingle().then(r => r.data as any, () => null),
    supabase.from('dealer_orders').select('rco_no').eq('closed_reason', 'cancelled').gte('closed_at', `${month}-01`).lt('closed_at', next).then(r => r.data ?? []),
    supabase.from('records').select('meta').eq('category', 'cancel_reason').then(r => r.data ?? []),
    supabase.from('records').select('id', { count: 'exact', head: true }).eq('category', 'stock_req').eq('status', 'requested').then(r => r.count ?? 0),
  ])
  const sas = adv.list.filter(a => a.active && /advisor/i.test(a.role ?? '') && a.short_name.toUpperCase() !== 'OFFICE')
  const leads = records.filter(r => r.category === 'lead')
  const mtd = leads.filter(r => createdMonthMY(r) === month)
  const open = (r: Rec) => !['order', 'lost'].includes(leadStage(r))

  // Lead-first rule over this month's orders (open + already sold).
  const leadByRco = new Map(leads.filter(r => r.meta?.rco_no).map(r => [String(r.meta!.rco_no).toUpperCase(), r]))
  const { data: soldMtd } = await supabase.from('dealer_sales').select('rco_no,rco_date,advisor_name,advisor_code').gte('rco_date', `${month}-01`)
  const { data: openMtd } = await supabase.from('dealer_orders').select('rco_no,rco_date,advisor_name').eq('active', true).gte('rco_date', `${month}-01`)
  const seen = new Set<string>()
  const checks: { sa: string; ok: boolean }[] = []
  for (const o of [...(openMtd ?? []), ...(soldMtd ?? [])] as any[]) {
    const rco = String(o.rco_no ?? '').toUpperCase()
    if (!rco || seen.has(rco)) continue
    seen.add(rco)
    const l = leadByRco.get(rco)
    checks.push({ sa: adv.short(o.advisor_name, o.advisor_code), ok: !!l && keyedOn(l) <= o.rco_date })
  }
  const pctOk = (xs: { ok: boolean }[]) => (xs.length ? Math.round((xs.filter(x => x.ok).length / xs.length) * 100) : null)

  // Firm forecast: owner's Tagged / Registered status on the Orders tab, or a target reg date this month.
  // Hiewa (own) forecast: without Parked bookings, with Parking ones (lib/firm-forecast.ts).
  const both = await getForecastBoth(month, situation)
  const noDate = both.fc.unknown

  const acts = records.filter(r => r.category === 'activity').map(toActivity)
    .filter(a => a.status !== 'cancelled' && !!a.date && (a.date.slice(0, 7) === month || (!!a.end && a.date.slice(0, 7) <= month && a.end.slice(0, 7) >= month)))
  const activityTarget = OUTLET_ACTIVITY_RULE.roadshow + OUTLET_ACTIVITY_RULE.showroom + OUTLET_ACTIVITY_RULE.socialPerWeek * weeks + OUTLET_ACTIVITY_RULE.saSessionsPerWeek * weeks * sas.length
  const plan = leadPlan(records, outlet?.orders != null ? Number(outlet.orders) : null, sas.length, month)
  const reasonSet = new Set((reasons as any[]).map(r => String(r.meta?.rco_no)))

  // Slowest variant per model group (Stock › Stock by variant).
  const variants = stock ? await getVariantClearance(stock.cars, stock.openBookings).catch(() => [] as VariantRow[]) : []
  const slowest: Record<string, VariantRow> = {}
  for (const v of variants) if (!slowest[v.group]) slowest[v.group] = v

  const sos = records.filter(r => r.category === 'sos')
  const bySa: DashProcess['bySa'] = {}
  for (const a of sas) {
    const mine = leads.filter(r => leadAdvisor(r) === a.short_name)
    bySa[a.short_name] = {
      leads: mine.filter(r => createdMonthMY(r) === month).length,
      leadTarget: plan.perSa,
      overdue: mine.filter(r => followUpState(r, today) === 'overdue').length,
      leadFirstPct: pctOk(checks.filter(c => c.sa === a.short_name)),
      completeness: avg(mine.filter(open).map(completeness)),
      sos: sos.filter(c => String(c.meta?.advisor) === a.short_name && String(c.created_at).slice(0, 7) === month).length,
      noDate: noDate.filter(c => adv.short(c.advisor_name) === a.short_name).length,
    }
  }

  // Disbursement (bank money waiting) — same rules as the Disbursement tab.
  const steps = new Map(records.filter(r => r.category === 'disb').map(r => [String(r.meta?.chassis), r.meta ?? {}]))
  const bankWait = records.filter(r => r.category === 'cash_in' && r.meta?.kind === 'bank_disbursement' && (r.status || '').toLowerCase() === 'waiting')
  const days = (a: string) => Math.round((Date.parse(today) - Date.parse(a)) / 86400_000)
  const disb = {
    waitingRm: bankWait.reduce((n, r) => n + Number(r.amount || 0), 0),
    waitingCars: bankWait.length,
    overdue: bankWait.filter(r => { const st = steps.get(String(r.meta?.chassis)); return st?.submitted_on && days(st.submitted_on) > 7 }).length,
    notSubmitted: bankWait.filter(r => !steps.get(String(r.meta?.chassis))?.submitted_on).length,
  }

  return {
    disb,
    attention: {
      sos: sos.filter(c => c.status !== 'answered').length,
      stockReq: stockReq,
      loanAtRisk: leads.filter(r => loanApprovedNoOrder(r) && (daysSinceApproval(r, today) ?? 99) > 3).length,
      overdue: leads.filter(r => followUpState(r, today) === 'overdue').length,
      cancelNoReason: (cancelled as any[]).filter(c => !reasonSet.has(String(c.rco_no))).length,
      // Cars under register without PDS / LSVM ticked (Stock tab, owner 17 Dec 2026).
      pds: (stock?.cars ?? []).filter(c => c.check_alert === 'pds').length,
      lsvm: (stock?.cars ?? []).filter(c => c.check_alert === 'lsvm').length,
    },
    process: {
      activities: acts.length, activityTarget,
      leads: mtd.length, leadsNeeded: plan.leadsNeeded, testDrives: mtd.filter(reachedTestDrive).length,
      orders: situation?.total.mtd ?? 0, orderHiewa: outlet?.orders != null ? Number(outlet.orders) : null, orderToyota: outlet?.toyota_orders != null ? Number(outlet.toyota_orders) : null,
      firm: both.hiewa.firm, salesHiewa: outlet?.sales != null ? Number(outlet.sales) : null, registered: both.hiewa.sold, noDate: noDate.length,
      leadFirstPct: pctOk(checks), completeness: avg(leads.filter(open).map(completeness)),
    },
    slowest,
    bySa,
  }
}

