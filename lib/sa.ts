import 'server-only'
import { supabase } from './supabase'
import { getAdvisors } from './advisors'

// Each active advisor's commitment (Targets & Commitments › SA) vs actual sales
// and bookings, plus productivity vs the Master Reference target. The house
// account (Office) is excluded from this ranking.
export type SaRow = {
  short: string; full: string | null
  commitMtd: number | null; salesMtd: number; orderCommitMtd: number | null; ordersMtd: number
  commitYtd: number; salesYtd: number; pctYtd: number | null
  productivity: number; productivityTarget: number | null
}

const nowMY = () => { const d = new Date(Date.now() + 8 * 3600_000); return { iso: d.toISOString().slice(0, 10), year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 } }

export async function saCommitments(onlyFullName?: string | null): Promise<{ month: number; year: number; rows: SaRow[] }> {
  const { year, month, iso } = nowMY()
  const monthStart = iso.slice(0, 7) + '-01'
  const adv = await getAdvisors()
  const people = adv.list.filter(a => a.active && !/house/i.test(a.role ?? '') && a.short_name.toUpperCase() !== 'OFFICE')

  // A sale counts in the month the car was REGISTERED.
  const sales: { advisor_code: string | null; advisor_name: string | null; reg_date: string }[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await supabase.from('dealer_sales').select('chassis_no,advisor_code,advisor_name,reg_date').gte('reg_date', `${year}-01-01`).lte('reg_date', `${year}-12-31`).order('chassis_no').range(a, a + 999)
    if (error || !data) break
    sales.push(...(data as any[]))
    if (data.length < 1000) break
  }
  const [{ data: orders }, { data: targets }] = await Promise.all([
    supabase.from('dealer_orders').select('advisor_name,rco_date').eq('active', true).gte('rco_date', monthStart),
    supabase.from('sa_targets').select('month,short_name,sales_target,order_commit').eq('year', year).lte('month', month),
  ])

  const shortOfSale = (s: { advisor_code: string | null; advisor_name: string | null }) => adv.short(s.advisor_name, s.advisor_code)
  const monthsElapsed = month // Jan..this month
  let rows: SaRow[] = people.map(p => {
    const mine = sales.filter(s => shortOfSale(s) === p.short_name)
    const t = (targets ?? []).filter((r: any) => String(r.short_name).toUpperCase() === p.short_name.toUpperCase())
    const tm = t.find((r: any) => r.month === month)
    const commitYtd = t.reduce((s: number, r: any) => s + Number(r.sales_target || 0), 0)
    const salesYtd = mine.length
    // productivity: average cars per month over the months they had a commitment (≈ months active this year)
    const activeMonths = Math.max(1, t.filter((r: any) => r.sales_target != null).length || monthsElapsed)
    return {
      short: p.short_name, full: p.full_name,
      commitMtd: tm?.sales_target != null ? Number(tm.sales_target) : null,
      salesMtd: mine.filter(s => s.reg_date >= monthStart).length,
      orderCommitMtd: tm?.order_commit != null ? Number(tm.order_commit) : null,
      ordersMtd: (orders ?? []).filter((o: any) => adv.short(o.advisor_name) === p.short_name).length,
      commitYtd, salesYtd,
      pctYtd: commitYtd ? Math.round((salesYtd / commitYtd) * 1000) / 10 : null,
      productivity: Math.round((salesYtd / activeMonths) * 10) / 10,
      productivityTarget: p.productivity_target,
    }
  })
  if (onlyFullName) {
    const me = adv.short(onlyFullName)
    rows = rows.filter(r => r.short === me)
  }
  rows.sort((a, b) => (b.pctYtd ?? -1) - (a.pctYtd ?? -1))
  return { month, year, rows }
}
