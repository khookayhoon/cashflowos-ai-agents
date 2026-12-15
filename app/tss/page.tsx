// 👉 TSS tab (Cars) — Toyota Service Savers prepaid packages, filled by the Drive sync
// from the portal's prepaid report (records where category='tss'; details in meta).
// Ownership rules live in lib/dealer/tss-rules.ts:
//   team of whoever issued it · counts only when the car was registered the same year ·
//   TSS ratio = Sales-team TSS ÷ cars we invoiced.
// Advisors see only their own packages and cars.
import Link from 'next/link'
import { getRecords, rm, type Rec } from '@/lib/records'
import Stat from '@/app/_components/Stat'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getSales, sameAdvisor, todayKL } from '@/lib/dealer/data'
import { getAdvisors } from '@/lib/advisors'
import { getModelGroupMap } from '@/lib/models'
import { ALL_GROUPS, groupOf } from '@/lib/model-defs'
import { TSS_FLAG_LABEL, type TssFlag } from '@/lib/dealer/tss-rules'
import { dmy } from '@/lib/fmt-date'
import { TSS_SHARE } from '@/lib/sa-kpi-defs'

export const dynamic = 'force-dynamic'

const MONTH_NAME = (d: string) => (d ? new Date(d.slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-MY', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—')
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : '—')

type Line = { name: string; carsY: number; tssY: number; carsM: number; tssM: number }
const line = (name: string): Line => ({ name, carsY: 0, tssY: 0, carsM: 0, tssM: 0 })

export default async function Tss({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { show = 'sales' } = await searchParams
  const seeAll = can.seeAllDealerData(user.role)
  const today = todayKL()
  const year = today.slice(0, 4)
  const month = today.slice(0, 7)

  const [records, sales, adv, groupMap] = await Promise.all([getRecords(), getSales(user), getAdvisors(), getModelGroupMap()])
  const mine = (r: Rec) => seeAll || sameAdvisor(r.meta?.advisor_full, user.advisor_name) || sameAdvisor(r.meta?.advisor_short, user.advisor_name)
  const all = records
    .filter(r => r.category === 'tss' && mine(r))
    .sort((a, b) => String(b.meta?.or_date ?? '').localeCompare(String(a.meta?.or_date ?? '')))
  const orDate = (r: Rec) => String(r.meta?.or_date ?? '')
  // The month a package counts in: Sales = the car's registration month; Service = paid date.
  const countDate = (r: Rec) => String(r.meta?.count_date ?? r.meta?.or_date ?? '')
  const thisYear = all.filter(r => countDate(r).startsWith(year))
  const counted = thisYear.filter(r => r.meta?.counts)
  const salesTss = counted.filter(r => r.meta?.team === 'sales')
  const serviceTss = counted.filter(r => r.meta?.team === 'service')
  const excluded = thisYear.filter(r => !r.meta?.counts)

  // Cars sold count by REGISTRATION date (invoice date if not registered yet).
  const soldOn = (s: (typeof sales)[number]) => s.reg_date ?? s.invoice_date ?? ''
  const carsY = sales.filter(s => soldOn(s).startsWith(year))
  const carsM = carsY.filter(s => soldOn(s).startsWith(month))
  const tssM = salesTss.filter(r => countDate(r).startsWith(month))

  // By model group
  const byModel = new Map(ALL_GROUPS.map(g => [g as string, line(g)]))
  for (const s of carsY) {
    const l = byModel.get(groupOf(groupMap, s.model_code))!
    l.carsY++
    if (soldOn(s).startsWith(month)) l.carsM++
  }
  for (const r of salesTss) {
    const l = byModel.get(groupOf(groupMap, r.meta?.model_code))!
    l.tssY++
    if (countDate(r).startsWith(month)) l.tssM++
  }
  const models = [...byModel.values()].filter(l => l.carsY || l.tssY)

  // By advisor (sales team): sales advisors by Short Name, other sales staff by name
  const byAdv = new Map<string, Line>()
  const get = (n: string) => byAdv.get(n) ?? byAdv.set(n, line(n)).get(n)!
  for (const s of carsY) {
    const l = get(adv.short(s.advisor_name, s.advisor_code))
    l.carsY++
    if (soldOn(s).startsWith(month)) l.carsM++
  }
  for (const r of salesTss) {
    const l = get(String(r.meta?.advisor ?? '—'))
    l.tssY++
    if (countDate(r).startsWith(month)) l.tssM++
  }
  // Advisors from the Master Reference (plus anyone else credited with TSS), best TSS ratio first.
  const isAdvisor = (n: string) => /advisor/i.test(adv.byShort.get(n.toUpperCase())?.role ?? '')
  const ratioY = (l: Line) => (l.carsY > 0 ? l.tssY / l.carsY : -1)
  const advisors = [...byAdv.values()]
    .filter(l => (isAdvisor(l.name) && l.carsY) || l.tssY)
    .sort((a, b) => ratioY(b) - ratioY(a) || b.tssY - a.tssY)
  // Ranked = advisors who sold cars this year (a ratio needs cars).
  const ranked = advisors.filter(l => isAdvisor(l.name) && l.carsY > 0)
  const pick = (cmp: (a: Line, b: Line) => number) => [...ranked].sort(cmp)[0] ?? null
  const bestY = pick((a, b) => b.tssY - a.tssY || ratioY(b) - ratioY(a))      // most TSS
  const bestPctY = pick((a, b) => ratioY(b) - ratioY(a) || b.tssY - a.tssY)   // best ratio
  const worstY = pick((a, b) => a.tssY - b.tssY || ratioY(a) - ratioY(b))     // fewest TSS
  const worstPctY = pick((a, b) => ratioY(a) - ratioY(b) || a.tssY - b.tssY)  // worst ratio
  const bestM = [...ranked].filter(l => l.tssM > 0).sort((a, b) => b.tssM - a.tssM || b.tssM / Math.max(b.carsM, 1) - a.tssM / Math.max(a.carsM, 1))[0] ?? null
  const target = Math.round(TSS_SHARE * 100)
  const below = (l: Line) => l.carsY > 0 && l.tssY / l.carsY < TSS_SHARE

  // Service team (who at the service counter sells TSS)
  const svc = new Map<string, { y: number; m: number }>()
  for (const r of serviceTss) {
    const n = String(r.meta?.advisor ?? '—')
    const v = svc.get(n) ?? { y: 0, m: 0 }
    v.y++
    if (countDate(r).startsWith(month)) v.m++
    svc.set(n, v)
  }
  const service = [...svc].sort((a, b) => b[1].y - a[1].y)

  const listed = show === 'service' ? serviceTss : show === 'excluded' ? excluded : show === 'all' ? thisYear : salesTss
  const tabs: [string, string, number][] = [
    ['sales', 'Sales team', salesTss.length],
    ['service', 'Service team', serviceTss.length],
    ['excluded', 'Sales — not counted', excluded.length],
    ['all', `All ${year}`, thisYear.length],
  ]

  return (
    <>
      <h1 className="ph">TSS 🔧</h1>
      <p className="cap">
        Toyota Service Savers — Sales-team TSS vs cars sold. A package belongs to the team that issued it. Sales TSS counts
        only when the car was registered in {year}; Service TSS counts for any registration year.
      </p>

      <div className="grid">
        <Stat label={`TSS ratio YTD — ${salesTss.length} TSS / ${carsY.length} cars`} value={pct(salesTss.length, carsY.length)} />
        <Stat label={`TSS ratio MTD — ${tssM.length} TSS / ${carsM.length} cars`} value={pct(tssM.length, carsM.length)} />
        <Stat label={`Service-team TSS ${year}`} value={serviceTss.length} />
        <Stat label="Sales TSS not counted (other reg year)" value={excluded.length} href="/tss?show=excluded" />
      </div>

      {seeAll && ranked.length ? (
        <>
          <div className="grid">
            <Stat label="🏆 Strongest YTD (most TSS)" value={bestY ? `${bestY.name} — ${bestY.tssY} TSS (${pct(bestY.tssY, bestY.carsY)})` : '—'} />
            <Stat label="🏆 Strongest YTD %" value={bestPctY ? `${bestPctY.name} — ${pct(bestPctY.tssY, bestPctY.carsY)} (${bestPctY.tssY}/${bestPctY.carsY})` : '—'} />
            <Stat label="⚠️ Weakest YTD (fewest TSS)" value={worstY ? `${worstY.name} — ${worstY.tssY} TSS (${pct(worstY.tssY, worstY.carsY)})` : '—'} yes />
            <Stat label="⚠️ Weakest YTD %" value={worstPctY ? `${worstPctY.name} — ${pct(worstPctY.tssY, worstPctY.carsY)} (${worstPctY.tssY}/${worstPctY.carsY})` : '—'} yes />
          </div>
          <div className="grid">
            <Stat label="⭐ Strongest MTD" value={bestM ? `${bestM.name} — ${bestM.tssM} TSS (${pct(bestM.tssM, bestM.carsM)})` : '—'} />
          </div>
        </>
      ) : null}

      <p className="rowlabel">By model — Sales-team TSS vs cars sold</p>
      <table className="tbl">
        <thead>
          <tr><th>Model</th><th>Cars YTD</th><th>TSS YTD</th><th>Ratio YTD</th><th>Cars MTD</th><th>TSS MTD</th><th>Ratio MTD</th></tr>
        </thead>
        <tbody>
          {models.map(l => (
            <tr key={l.name}>
              <td data-label="Model">{l.name}</td>
              <td data-label="Cars YTD">{l.carsY}</td>
              <td data-label="TSS YTD">{l.tssY}</td>
              <td data-label="Ratio YTD">{pct(l.tssY, l.carsY)}</td>
              <td data-label="Cars MTD">{l.carsM}</td>
              <td data-label="TSS MTD">{l.tssM}</td>
              <td data-label="Ratio MTD">{pct(l.tssM, l.carsM)}</td>
            </tr>
          ))}
          <tr>
            <td data-label="Model"><b>Total</b></td>
            <td data-label="Cars YTD"><b>{carsY.length}</b></td>
            <td data-label="TSS YTD"><b>{salesTss.length}</b></td>
            <td data-label="Ratio YTD"><b>{pct(salesTss.length, carsY.length)}</b></td>
            <td data-label="Cars MTD"><b>{carsM.length}</b></td>
            <td data-label="TSS MTD"><b>{tssM.length}</b></td>
            <td data-label="Ratio MTD"><b>{pct(tssM.length, carsM.length)}</b></td>
          </tr>
        </tbody>
      </table>

      <p className="rowlabel">By advisor — Sales team, best TSS ratio first (target {target}% of cars sold)</p>
      <table className="tbl">
        <thead>
          <tr><th>#</th><th>Advisor</th><th>Cars YTD</th><th>TSS YTD</th><th>Ratio YTD</th><th>vs {target}%</th><th>Cars MTD</th><th>TSS MTD</th><th>Ratio MTD</th></tr>
        </thead>
        <tbody>
          {advisors.map((l, i) => {
            const weakest = worstPctY === l
            const low = below(l)
            const gap = l.carsY > 0 ? Math.round((l.tssY / l.carsY - TSS_SHARE) * 1000) / 10 : null
            return (
            <tr key={l.name} style={weakest ? { background: 'rgba(200, 40, 40, 0.12)', fontWeight: 600 } : undefined}>
              <td data-label="#">{i + 1}</td>
              <td data-label="Advisor">
                {l.name}
                {bestY === l ? ' 🏆' : ''}
                {bestPctY === l ? ' 🎯' : ''}
                {bestM === l ? ' ⭐' : ''}
                {weakest ? <span className="pill overdue" style={{ marginLeft: 6 }}>weakest %</span> : null}
              </td>
              <td data-label="Cars YTD">{l.carsY || '—'}</td>
              <td data-label="TSS YTD">{l.tssY}</td>
              <td data-label="Ratio YTD" style={low ? { color: 'var(--rust)', fontWeight: 600 } : undefined}>{pct(l.tssY, l.carsY)}</td>
              <td data-label={`vs ${target}%`} style={low ? { color: 'var(--rust)' } : undefined}>
                {gap == null ? '—' : `${gap > 0 ? '+' : ''}${gap} pts`}
              </td>
              <td data-label="Cars MTD">{l.carsM || '—'}</td>
              <td data-label="TSS MTD">{l.tssM}</td>
              <td data-label="Ratio MTD">{pct(l.tssM, l.carsM)}</td>
            </tr>
            )
          })}
        </tbody>
      </table>
      {seeAll ? (
        <p className="cap" style={{ marginTop: -4 }}>
          🏆 most TSS YTD · 🎯 best ratio YTD · ⭐ strongest MTD · red ratio = below the {target}% target · shaded row = weakest %.
        </p>
      ) : null}

      {seeAll && service.length ? (
        <>
          <p className="rowlabel">Service team TSS {year} — all registration years (not in the ratio)</p>
          <table className="tbl">
            <thead><tr><th>Staff</th><th>TSS YTD</th><th>TSS MTD</th></tr></thead>
            <tbody>
              {service.map(([n, v]) => (
                <tr key={n}><td data-label="Staff">{n}</td><td data-label="TSS YTD">{v.y}</td><td data-label="TSS MTD">{v.m}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <p className="rowlabel">Packages</p>
      <p className="cap" style={{ marginTop: -4 }}>
        {tabs.map(([k, label, n], i) => (
          <span key={k}>
            {i ? ' · ' : ''}
            {show === k ? <b>{label} ({n})</b> : <Link href={`/tss?show=${k}`}>{label} ({n})</Link>}
          </span>
        ))}
      </p>
      {listed.length === 0 ? (
        <div className="empty">No packages here.</div>
      ) : (
        <table className="tbl">
          <thead>
            <tr><th>Sold</th><th>Counts in</th><th>Customer</th><th>Car</th><th>Team</th><th>Credited to</th><th>Reg year</th><th>Amount</th><th>Valid till</th></tr>
          </thead>
          <tbody>
            {listed.map(r => {
              const flags = (r.meta?.flags ?? []) as TssFlag[]
              return (
                <tr key={r.id}>
                  <td data-label="Sold">{dmy(orDate(r))}</td>
                  <td data-label="Counts in">{countDate(r).slice(0, 7) === orDate(r).slice(0, 7) ? '—' : MONTH_NAME(countDate(r))}</td>
                  <td data-label="Customer">{r.meta?.customer ?? '—'}</td>
                  <td data-label="Car">
                    {r.title}
                    {r.meta?.car_sold_by_us
                      ? ''
                      : r.meta?.reg_year != null && Number(r.meta.reg_year) < Number(year)
                        ? <span className="cap"> · {r.meta.reg_year}-registered car</span>
                        : <span className="cap"> · other dealer</span>}
                  </td>
                  <td data-label="Team">{r.meta?.team === 'sales' ? 'Sales' : 'Service'}</td>
                  <td data-label="Credited to">
                    {r.meta?.advisor ?? '—'}
                    {r.meta?.keyed_by ? <span className="cap"> · keyed by {r.meta.keyed_by}</span> : null}
                  </td>
                  <td data-label="Reg year">
                    {r.meta?.reg_year ?? '—'}
                    {flags.map(f => (
                      <span key={f} className={`pill ${f === 'reg_no_mismatch' ? 'waiting' : 'overdue'}`} style={{ marginLeft: 6 }} title={TSS_FLAG_LABEL[f]}>
                        {TSS_FLAG_LABEL[f]}
                      </span>
                    ))}
                  </td>
                  <td data-label="Amount">{rm(r.amount)}</td>
                  <td data-label="Valid till">{r.due_date ? dmy(r.due_date) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </>
  )
}
