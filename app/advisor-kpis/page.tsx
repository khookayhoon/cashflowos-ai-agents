// 📊 Advisor KPIs — Owner / Manager / Admin key in each advisor's monthly figures
// (from Toyota's portal reports): TSS, SSI Outlet, SSI SA, NPS, 1st / Sub Year
// insurance renewals, Toyota MyApps — plus each advisor's renewal + MyApps targets.
// These feed the YTD / MTD scorecard on every advisor's Dashboard.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { getAdvisors } from '@/lib/advisors'
import { getSaKpi } from '@/lib/sa-kpi'
import { SA_KPI_FIELDS } from '@/lib/sa-kpi-defs'
import { MONTHS } from '@/lib/kpi-defs'
import { nowMY } from '@/lib/kpi'
import SaKpiInput from '@/app/_components/SaKpiInput'

export const dynamic = 'force-dynamic'

export default async function AdvisorKpis({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireUser(['owner', 'manager', 'admin'])
  const now = nowMY()
  const { month: mp } = await searchParams
  const pick = mp && /^\d{4}-\d{2}$/.test(mp) ? mp.split('-').map(Number) : [now.year, now.month]
  const [year, month] = pick[1] >= 1 && pick[1] <= 12 ? pick : [now.year, now.month]

  const [adv, rows] = await Promise.all([getAdvisors(), getSaKpi(year)])
  const people = adv.list.filter(a => a.active && a.short_name.toUpperCase() !== 'OFFICE' && !/house/i.test(a.role ?? ''))
  const val = (short: string, metric: string) =>
    rows.find(r => r.month === month && r.metric === metric && r.short_name.toUpperCase() === short.toUpperCase())?.value ?? null

  const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`
  const prev = month === 1 ? ym(year - 1, 12) : ym(year, month - 1)
  const next = month === 12 ? ym(year + 1, 1) : ym(year, month + 1)

  return (
    <>
      <h1 className="ph">Advisor KPIs 📊</h1>
      <p className="cap">
        Key in each advisor&apos;s figures for the month from Toyota&apos;s portal reports — type a number and press Enter (empty clears it).
        They feed the YTD / MTD scorecard on each advisor&apos;s Dashboard. Sales are counted automatically; the TSS target is 15% of sales.
      </p>

      <p className="cap" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <Link href={`/advisor-kpis?month=${prev}`}>← {MONTHS[(month + 10) % 12]}</Link>
        <b style={{ fontSize: 16 }}>{MONTHS[month - 1]} {year}</b>
        <Link href={`/advisor-kpis?month=${next}`}>{MONTHS[month % 12]} →</Link>
      </p>

      <section className="abox">
        <div className="abox-b flush tgt-wrap">
          <table className="tbl sakpi-tbl">
            <thead>
              <tr><th>Advisor</th>{SA_KPI_FIELDS.map(f => <th key={f.key}>{f.label}</th>)}</tr>
            </thead>
            <tbody>
              {people.map(a => (
                <tr key={a.short_name}>
                  <td data-label="Advisor"><b>{a.short_name}</b></td>
                  {SA_KPI_FIELDS.map(f => (
                    <td key={f.key} data-label={f.label}>
                      <SaKpiInput shortName={a.short_name} year={year} month={month} metric={f.key} label={f.label} value={val(a.short_name, f.key)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
