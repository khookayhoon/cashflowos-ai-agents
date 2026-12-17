import 'server-only'
import { supabase } from './supabase'
import { getAdvisors } from './advisors'
import { getJpjRegistered } from './jpj'
import { getParkInfo } from './park'

// Each active advisor's commitment (Targets & Commitments › SA) vs actual sales
// and bookings, plus productivity vs the Master Reference target. The house
// account (Office) is excluded from this ranking.
export type SaRow = {
  short: string; full: string | null
  commitMtd: number | null; salesMtd: number; orderCommitMtd: number | null; ordersMtd: number
  commitYtd: number; salesYtd: number; pctYtd: number | null
  productivity: number; productivityTarget: number | null
  // YTD ranking = productivity vs the advisor's target (Master Reference: 4.5 cars/month; John 4.0)
  activeMonths: number          // months since their first month in the commitments sheet; this month counted by days passed
  productivityPct: number | null // productivity ÷ target × 100
  ytdProdTarget: number | null   // target × active months (cars expected so far)
  // MTD pace + pipeline (Dashboard commitments board)
  expectedToday: number | null // monthly commit × days passed ÷ days in month
  openOrders: number; matchedOrders: number // open bookings (RCO not invoiced) and those with a car matched
  forecast: number // registered this month + bookings with a car matched
  toyotaId: string | null
}

const nowMY = () => { const d = new Date(Date.now() + 8 * 3600_000); return { iso: d.toISOString().slice(0, 10), year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 } }

export async function saCommitments(onlyFullName?: string | null): Promise<{ month: number; year: number; rows: SaRow[] }> {
  const { year, month, iso } = nowMY()
  const monthStart = iso.slice(0, 7) + '-01'
  const adv = await getAdvisors()
  const people = adv.list.filter(a => a.active && !/house/i.test(a.role ?? '') && a.short_name.toUpperCase() !== 'OFFICE')

  // A sale counts in the month the car was REGISTERED.
  const sales: { advisor_code: string | null; advisor_name: string | null; reg_date: string; rco_no?: string | null }[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await supabase.from('dealer_sales').select('chassis_no,rco_no,advisor_code,advisor_name,reg_date').gte('reg_date', `${year}-01-01`).lte('reg_date', `${year}-12-31`).order('chassis_no').range(a, a + 999)
    if (error || !data) break
    sales.push(...(data as any[]))
    if (data.length < 1000) break
  }
  // STM "JPJ Reg" = Y, not in the Sales Register yet → registered today.
  for (const j of await getJpjRegistered().catch(() => [])) sales.push({ advisor_code: null, advisor_name: j.advisor_name, reg_date: j.reg_date, rco_no: j.rco_no })
  // Parked (other outlets' bookings) are not SA sales; Parking bookings marked Registered are (lib/park.ts).
  const park = await getParkInfo().catch(() => null)
  if (park) {
    for (let i = sales.length - 1; i >= 0; i--) if (park.isParkedIn(sales[i].rco_no)) sales.splice(i, 1)
    for (const p of park.out) if (p.registered_on?.startsWith(String(year))) sales.push({ advisor_code: null, advisor_name: p.advisor_name, reg_date: p.registered_on, rco_no: p.rco_no })
  }
  const [{ data: orders }, { data: targets }, { data: open }] = await Promise.all([
    supabase.from('dealer_orders').select('advisor_name,rco_date').eq('active', true).gte('rco_date', monthStart),
    supabase.from('sa_targets').select('month,short_name,sales_target,order_commit').eq('year', year).lte('month', month),
    supabase.from('dealer_orders').select('advisor_name,matched_chassis').eq('active', true),
  ])
  const day = Number(iso.slice(8, 10))
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()

  const shortOfSale = (s: { advisor_code: string | null; advisor_name: string | null }) => adv.short(s.advisor_name, s.advisor_code)
  const monthsElapsed = month // Jan..this month
  let rows: SaRow[] = people.map(p => {
    const mine = sales.filter(s => shortOfSale(s) === p.short_name)
    const t = (targets ?? []).filter((r: any) => String(r.short_name).toUpperCase() === p.short_name.toUpperCase())
    const tm = t.find((r: any) => r.month === month)
    const commitYtd = t.reduce((s: number, r: any) => s + Number(r.sales_target || 0), 0)
    const salesYtd = mine.length
    // Productivity: cars per month since their first month in the commitments sheet (John from April);
    // the current month counts only for the days that have passed.
    const firstMonth = Math.min(...t.filter((r: any) => r.sales_target != null).map((r: any) => Number(r.month)), monthsElapsed)
    const activeMonths = Math.max(0.1, month - firstMonth + day / daysInMonth)
    return {
      short: p.short_name, full: p.full_name,
      commitMtd: tm?.sales_target != null ? Number(tm.sales_target) : null,
      salesMtd: mine.filter(s => s.reg_date >= monthStart).length,
      orderCommitMtd: tm?.order_commit != null ? Number(tm.order_commit) : null,
      ordersMtd: (orders ?? []).filter((o: any) => adv.short(o.advisor_name) === p.short_name).length,
      commitYtd, salesYtd,
      pctYtd: commitYtd ? Math.round((salesYtd / commitYtd) * 1000) / 10 : null,
      productivity: Math.round((salesYtd / activeMonths) * 10) / 10,
      activeMonths: Math.round(activeMonths * 10) / 10,
      productivityPct: p.productivity_target ? Math.round((salesYtd / activeMonths / p.productivity_target) * 1000) / 10 : null,
      ytdProdTarget: p.productivity_target ? Math.round(p.productivity_target * activeMonths) : null,
      productivityTarget: p.productivity_target,
      expectedToday: tm?.sales_target != null ? Math.round((Number(tm.sales_target) * day) / daysInMonth) : null,
      openOrders: (open ?? []).filter((o: any) => adv.short(o.advisor_name) === p.short_name).length,
      matchedOrders: (open ?? []).filter((o: any) => o.matched_chassis && adv.short(o.advisor_name) === p.short_name).length,
      forecast: 0,
      toyotaId: p.toyota_id,
    }
  })
  for (const r of rows) r.forecast = r.salesMtd + r.matchedOrders
  if (onlyFullName) {
    const me = adv.short(onlyFullName)
    rows = rows.filter(r => r.short === me)
  }
  rows.sort((a, b) => (b.pctYtd ?? -1) - (a.pctYtd ?? -1))
  return { month, year, rows }
}
