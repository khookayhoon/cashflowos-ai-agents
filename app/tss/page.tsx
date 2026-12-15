// 👉 TSS tab (Cars) — Toyota Service Savers prepaid packages, filled by the Drive sync
// from the portal's prepaid report (records where category='tss'; details in meta).
// Ownership rules live in lib/dealer/tss-rules.ts:
//   team of whoever issued it · counts only when the car was registered the same year ·
//   TSS ratio = Sales-team TSS ÷ cars we invoiced.
// Advisors see only their own packages and cars.
import Link from 'next/link'
import { getRecords, rm, type Rec } from '@/lib/records'
import Stat from '@/app/_components/Stat'
import TssBoard from '@/app/_components/TssBoard'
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
  // This year's car sales whose TSS was bought at the Service counter instead of from Sales.
  const toService = serviceTss.filter(r => r.meta?.car_sold_by_us && Number(r.meta?.our_reg_year) === Number(year))
  const excludedYears = [...new Set(excluded.map(r => r.meta?.reg_year).filter((y: unknown) => y != null))].sort()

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
  const target = Math.round(TSS_SHARE * 100)
  const gap = (n: number, d: number) => (d > 0 ? Math.round((n / d - TSS_SHARE) * 1000) / 10 : null)
  const gapY = gap(salesTss.length, carsY.length)
  const gapM = gap(tssM.length, carsM.length)


  const advEntries = advisors.map(l => {
    const id = adv.byShort.get(l.name.toUpperCase())?.toyota_id
    return { key: l.name, name: l.name, sub: id ? `SA #${id}` : null, mtd: { tss: l.tssM, cars: l.carsM }, ytd: { tss: l.tssY, cars: l.carsY } }
  })

  // Lost to Service: this year's cars WE sold whose TSS was bought at the Service counter.
  const saleByChassis = new Map(sales.map(s => [s.chassis_no, s]))
  const lost = toService
    .map(r => {
      const sale = saleByChassis.get(String(r.meta?.chassis ?? ''))
      const regDate = sale?.reg_date ?? null
      const days = regDate ? Math.round((Date.parse(orDate(r)) - Date.parse(regDate)) / 86400_000) : null
      return { r, regDate, days, sa: sale ? adv.short(sale.advisor_name, sale.advisor_code) : '—', group: groupOf(groupMap, r.meta?.model_code) }
    })
    .sort((a, b) => orDate(b.r).localeCompare(orDate(a.r)))

  const listed = show === 'service' ? serviceTss : show === 'excluded' ? excluded : show === 'all' ? thisYear : salesTss
  const tabs: [string, string, number][] = [
    ['sales', 'Sales team', salesTss.length],
    ['service', 'Service team', serviceTss.length],
    ['excluded', 'Sales — not counted', excluded.length],
    ['all', `All ${year}`, thisYear.length],
  ]

  return (
    <div className="tss-page">
      <h1 className="ph">TSS 🔧</h1>
      <p className="cap">
        Toyota Service Savers — Sales-team TSS vs cars sold. A package belongs to the team that issued it. Sales TSS counts
        only when the car was registered in {year}; Service TSS counts for any registration year.
      </p>

      {/* Five KPI boxes — Toyota palette: black text, red only as the accent */}
      <div className="tss-kpis">
        <div className="tk tk-target">
          <p className="tk-l">Toyota target</p>
          <p className="tk-v">{target}%</p>
          <p className="tk-s">Sales-team TSS ÷ cars sold</p>
        </div>
        <div className={`tk${gapY != null && gapY < 0 ? ' tk-below' : ''}`}>
          <p className="tk-l">TSS ratio YTD</p>
          <p className="tk-v">{pct(salesTss.length, carsY.length)}</p>
          <p className="tk-s">{salesTss.length} TSS / {carsY.length} cars{gapY != null ? ` · ${gapY >= 0 ? '+' : ''}${gapY} pts vs target` : ''}</p>
        </div>
        <div className={`tk${gapM != null && gapM < 0 ? ' tk-below' : ''}`}>
          <p className="tk-l">TSS ratio MTD</p>
          <p className="tk-v">{pct(tssM.length, carsM.length)}</p>
          <p className="tk-s">{tssM.length} TSS / {carsM.length} cars{gapM != null ? ` · ${gapM >= 0 ? '+' : ''}${gapM} pts vs target` : ''}</p>
        </div>
        <Link href="#lost" className="tk tk-link">
          <p className="tk-l">Our {year} car sales → TSS bought at Service</p>
          <p className="tk-v">{toService.length}</p>
          <p className="tk-s">{pct(toService.length, carsY.length)} of {carsY.length} cars sold · lost to Service</p>
        </Link>
        <Link href="/tss?show=excluded" className="tk tk-link">
          <p className="tk-l">Sales TSS not counted ({excludedYears.length ? excludedYears.join(', ') : 'other years'})</p>
          <p className="tk-v">{excluded.length}</p>
          <p className="tk-s">Cars registered {excludedYears.length ? `in ${excludedYears.join(', ')}` : 'in another year'}, TSS sold in {year}</p>
        </Link>
      </div>

      {seeAll && ranked.length ? (
        <div className="grid">
          <Stat label="🏆 Strongest YTD (most TSS)" value={bestY ? `${bestY.name} — ${bestY.tssY} TSS (${pct(bestY.tssY, bestY.carsY)})` : '—'} />
          <Stat label="🏆 Strongest YTD %" value={bestPctY ? `${bestPctY.name} — ${pct(bestPctY.tssY, bestPctY.carsY)} (${bestPctY.tssY}/${bestPctY.carsY})` : '—'} />
          <Stat label="⚠️ Weakest YTD (fewest TSS)" value={worstY ? `${worstY.name} — ${worstY.tssY} TSS (${pct(worstY.tssY, worstY.carsY)})` : '—'} yes />
          <Stat label="⚠️ Weakest YTD %" value={worstPctY ? `${worstPctY.name} — ${pct(worstPctY.tssY, worstPctY.carsY)} (${worstPctY.tssY}/${worstPctY.carsY})` : '—'} yes />
        </div>
      ) : null}

      <p className="rowlabel">By model — Sales-team TSS vs cars sold · all models {pct(salesTss.length, carsY.length)} YTD, {pct(tssM.length, carsM.length)} MTD</p>
      <TssBoard
        title="TSS by model"
        target={target}
        entries={models.map(l => ({ key: l.name, name: l.name, mtd: { tss: l.tssM, cars: l.carsM }, ytd: { tss: l.tssY, cars: l.carsY } }))}
      />

      <p className="rowlabel">By advisor — Sales team · best TSS ratio (target {target}% of cars sold) · most TSS</p>
      <div className="tss-boards">
        <TssBoard
          title="Best TSS ratio"
          target={target}
          columns={1}
          me={seeAll ? null : adv.short(user.advisor_name)}
          entries={advEntries}
        />
        <TssBoard
          title="Most TSS sold"
          target={target}
          columns={1}
          sortBy="count"
          me={seeAll ? null : adv.short(user.advisor_name)}
          entries={advEntries}
        />
      </div>

      {seeAll ? (
        <>
          <p className="rowlabel" id="lost">Lost to Service — our {year} car sales whose customer bought TSS at the Service counter ({lost.length})</p>
          {lost.length === 0 ? (
            <div className="empty">None — every TSS on our {year} cars was sold by the sales team.</div>
          ) : (
            <table className="tbl">
              <thead>
                <tr><th>Reg no.</th><th>Model</th><th>SA (sold the car)</th><th>Registered</th><th>TSS bought</th><th>Days after reg.</th><th>Sold by (Service)</th><th>Customer</th><th>Amount</th></tr>
              </thead>
              <tbody>
                {lost.map(x => (
                  <tr key={x.r.id}>
                    <td data-label="Reg no."><b>{x.r.meta?.reg_no ?? '—'}</b></td>
                    <td data-label="Model">{x.group} <span className="dt-sub">{x.r.meta?.model_code ?? ''}</span></td>
                    <td data-label="SA (sold the car)">{x.sa}</td>
                    <td data-label="Registered">{x.regDate ? dmy(x.regDate) : '—'}</td>
                    <td data-label="TSS bought">{dmy(orDate(x.r))}</td>
                    <td data-label="Days after reg.">{x.days ?? '—'}</td>
                    <td data-label="Sold by (Service)">{x.r.meta?.advisor ?? '—'}</td>
                    <td data-label="Customer">{x.r.meta?.customer ?? '—'}</td>
                    <td data-label="Amount">{rm(x.r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}

      <p className="rowlabel">Every TSS receipt in the report — pick a list to check (the numbers above are built from these)</p>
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
    </div>
  )
}
