import { requireUser } from '@/lib/auth'
import { getTargets, nowMY } from '@/lib/kpi'
import TargetsForm from './TargetsForm'
import ModelGroupsForm from './ModelGroupsForm'
import { modelCodeFamilies } from '@/lib/models'

export const dynamic = 'force-dynamic'

// KPI Targets — Owner / Manager enter the year's targets for the Dashboard scorecard.
export default async function TargetsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const me = await requireUser(['owner', 'manager'])
  const { year: y } = await searchParams
  const now = nowMY()
  const year = y && /^\d{4}$/.test(y) ? Number(y) : now.year
  const [targets, families] = await Promise.all([getTargets(year), modelCodeFamilies()])
  return (
    <>
      <h1 className="ph">KPI Targets 🎯</h1>
      <p className="cap">
        Enter the plan for each month (sales OAP, TSS, insurance renewals) and the target score for SSI and NPS.
        The Dashboard compares year-to-date actuals against these.
      </p>
      <form method="get" className="row-actions" style={{ margin: '10px 0 16px' }}>
        <label className="cap" htmlFor="year">Year</label>
        <select id="year" name="year" defaultValue={String(year)} className="role-select">
          {[now.year - 1, now.year, now.year + 1].map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <button className="btn ghost" type="submit">Show</button>
      </form>
      <TargetsForm key={year} year={year} initial={targets} />
      <ModelGroupsForm families={families} canEdit={me.role === 'owner'} />
    </>
  )
}
