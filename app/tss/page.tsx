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
import TssAdvisorTabs from '@/app/_components/TssAdvisorTabs'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getSales, sameAdvisor, todayKL } from '@/lib/dealer/data'
import { getAdvisors } from '@/lib/advisors'
import { getModelGroupMap } from '@/lib/models'
import { ALL_GROUPS, groupOf } from '@/lib/model-defs'
import { TSS_FLAG_LABEL, type TssFlag } from '@/lib/dealer/tss-rules'
import { dmy } from '@/lib/fmt-date'
import { TSS_SHARE } from '@/lib/sa-kpi-defs'
import { TSS_PRICES, tssOffer, type TssPrice } from '@/lib/tss-prices'

export const dynamic = 'force-dynamic'

const MONTH_NAME = (d: string) => (d ? new Date(d.slice(0, 7) + '-01T00:00:00Z').toLocaleDateString('en-MY', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—')
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : '—')

type Line = { name: string; carsY: number; tssY: number; carsM: number; tssM: number }
const line = (name: string): Line => ({ name, carsY: 0, tssY: 0, carsM: 0, tssM: 0 })

/** TSS chances: the package to offer — price, what the customer saves, what the SA earns. */
const offerCell = (p: TssPrice | null) =>
  p ? <td><b>{rm(p.price)}</b><span className="dt-sub">saves {rm(p.total)} · SA {rm(p.comm)}</span></td> : <td className="muted">—</td>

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

  // ── TSS chances (owner, 16 Dec 2026): cars registered within the last month with no TSS yet —
  // the SA can still sell it before the 1st service. Window = 30 days after registration.
  const WINDOW = 30
  const tssChassis = new Set(records.filter(r => r.category === 'tss').map(r => String(r.meta?.chassis ?? '')).filter(Boolean))
  const daysSince = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86400_000)
  const chances = sales
    .filter(s => s.reg_date && daysSince(s.reg_date) >= 0 && daysSince(s.reg_date) <= WINDOW && !tssChassis.has(s.chassis_no))
    .map(s => ({ s, sa: adv.short(s.advisor_name, s.advisor_code), left: WINDOW - daysSince(s.reg_date!), group: groupOf(groupMap, s.model_code) }))
    .sort((a, b) => a.left - b.left)
  const chancesBySa = [...chances.reduce((m, c) => m.set(c.sa, [...(m.get(c.sa) ?? []), c]), new Map<string, typeof chances>())]
    .map(([sa, cs]) => ({ sa, n: cs.length, soonest: Math.min(...cs.map(c => c.left)) }))
    .sort((a, b) => b.n - a.n || (a.soonest ?? 99) - (b.soonest ?? 99))
  // Cars sold this year with no TSS at all (any team), per model.
  const noTssBy = new Map<string, number>()
  for (const s of carsY) if (!tssChassis.has(s.chassis_no)) { const g = groupOf(groupMap, s.model_code); noTssBy.set(g, (noTssBy.get(g) ?? 0) + 1) }
  const lostBySa = [...lost.reduce((m, x) => m.set(x.sa, [...(m.get(x.sa) ?? []), x]), new Map<string, typeof lost>())]
    .map(([sa, xs]) => ({ sa, n: xs.length, rm: xs.reduce((t, x) => t + Number(x.r.amount || 0), 0) })).sort((a, b) => b.n - a.n || b.rm - a.rm)
  const lostRm = lost.reduce((t, x) => t + Number(x.r.amount || 0), 0)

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

      {/* Five boxes (house style) */}
      <div className="tss-kpis order-kpis">
        <div className={`tk${gapY != null && gapY < 0 ? ' tk-below' : ''}`}>
          <p className="tk-l">TSS ratio YTD</p>
          <p className="tk-v">{pct(salesTss.length, carsY.length)}<small> · target {target}%</small></p>
          <p className="tk-s">{salesTss.length} TSS / {carsY.length} cars{gapY != null ? ` · ${gapY >= 0 ? '+' : ''}${gapY} pts vs target` : ''}</p>
        </div>
        <div className={`tk${gapM != null && gapM < 0 ? ' tk-below' : ''}`}>
          <p className="tk-l">TSS ratio MTD</p>
          <p className="tk-v">{pct(tssM.length, carsM.length)}</p>
          <p className="tk-s">{tssM.length} TSS / {carsM.length} cars{gapM != null ? ` · ${gapM >= 0 ? '+' : ''}${gapM} pts vs target` : ''}</p>
        </div>
        <Link href="#chances" className={`tk tk-link${chances.length ? ' tk-below' : ''}`}>
          <p className="tk-l">TSS chances open</p>
          <p className="tk-v">{chances.length}<small> cars</small></p>
          <p className="tk-s">registered in the last {WINDOW} days, no TSS yet{chances.length ? ` · ${chances.filter(c => c.left <= 7).length} close within 7 days` : ''}</p>
        </Link>
        <Link href="#lost" className={`tk tk-link${toService.length ? ' tk-below' : ''}`}>
          <p className="tk-l">Lost to Service</p>
          <p className="tk-v">{toService.length}<small> · {rm(lostRm)}</small></p>
          <p className="tk-s">our {year} cars whose TSS was sold at the Service counter</p>
        </Link>
        <Link href="/tss?show=excluded#receipts" className="tk tk-link">
          <p className="tk-l">Not counted ({excludedYears.length ? excludedYears.join(', ') : 'other years'} cars)</p>
          <p className="tk-v">{excluded.length}</p>
          <p className="tk-s">Sales TSS on cars registered {excludedYears.length ? `in ${excludedYears.join(', ')}` : 'in another year'}</p>
        </Link>
      </div>

      <p className="rowlabel" id="chances">TSS chances · {chances.length} car{chances.length === 1 ? '' : 's'} registered in the last {WINDOW} days without TSS — sell it before the 1st service</p>
      <section className="lb-card model-card">
        <header className="lb-head">
          <div className="lb-tabs"><span className="on lb-tab-static">CHANCES</span></div>
          <span className="lb-title">Window closes {WINDOW} days after registration · soonest first</span>
        </header>
        {chances.length === 0 ? <p className="lb-note">No open chances — every car registered in the last {WINDOW} days has TSS. 👍</p> : (
          <table className="tbl age-grid">
            <thead><tr><th>Customer</th>{seeAll ? <th>SA</th> : null}<th>Car</th><th>Registered</th><th>3 years</th><th>5 years</th><th>Days left</th></tr></thead>
            <tbody>
              {chances.map(c => (
                <tr key={c.s.chassis_no}>
                  <td><b>{c.s.customer_name ?? '—'}</b><span className="dt-sub">{c.s.reg_no ?? c.s.chassis_no}</span></td>
                  {seeAll ? <td>{c.sa}</td> : null}
                  <td>{c.group}<span className="dt-sub">{c.s.model_code ?? '—'}</span></td>
                  <td>{dmy(c.s.reg_date)}</td>
                  {(() => { const o = tssOffer(c.s.model_code); return <>{offerCell(o.y3)}{offerCell(o.y5)}</> })()}
                  <td className={c.left <= 7 ? 'neg' : ''}><b>{c.left}</b> day{c.left === 1 ? '' : 's'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <details className="fold">
        <summary>TSS price list — Peninsular &amp; East Malaysia, 3 and 5 years (Toyota, 1 Nov 2026)</summary>
        {([5, 3] as const).map(y => (
          <section key={y} className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static">{y} YEARS</span></div>
              <span className="lb-title">Retail vs TSS price · what the customer saves · SA commission per package</span>
            </header>
            <table className="tbl age-grid">
              <thead><tr><th>Package</th><th>Retail</th><th>TSS price</th><th>Customer saves</th><th>Maintenance savings</th><th>Total savings</th><th>SA commission</th><th>Model codes</th></tr></thead>
              <tbody>
                {TSS_PRICES.filter(p => p.years === y).map((p, i) => (
                  <tr key={`${p.pkg}-${i}`}>
                    <td><b>{p.pkg}</b></td>
                    <td>{rm(p.retail)}</td>
                    <td><b>{rm(p.price)}</b></td>
                    <td>{rm(p.saving)}</td>
                    <td>{rm(p.maint)}</td>
                    <td>{rm(p.total)}</td>
                    <td><b>{rm(p.comm)}</b></td>
                    <td className="det-sa">{p.codes.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </details>

      <p className="rowlabel">By model — Sales-team TSS vs cars sold · all models {pct(salesTss.length, carsY.length)} YTD, {pct(tssM.length, carsM.length)} MTD</p>
      <TssBoard
        title="TSS by model"
        target={target}
        entries={models.map(l => ({ key: l.name, name: l.name, sub: noTssBy.get(l.name) ? `${noTssBy.get(l.name)} cars without TSS` : null, mtd: { tss: l.tssM, cars: l.carsM }, ytd: { tss: l.tssY, cars: l.carsY } }))}
      />

      <p className="rowlabel">By advisor — Sales team · ratio (target {target}% of cars sold) · count · open chances</p>
      <TssAdvisorTabs entries={advEntries} target={target} me={seeAll ? null : adv.short(user.advisor_name)} chances={chancesBySa} />

      {seeAll ? (
        <>
          <p className="rowlabel" id="lost">Lost to Service — our {year} car sales whose customer bought TSS at the Service counter ({lost.length} · {rm(lostRm)})</p>
          {lostBySa.length ? <p className="cap" style={{ marginTop: -4 }}>By SA: {lostBySa.map(x => `${x.sa} ${x.n} (${rm(x.rm)})`).join(' · ')}</p> : null}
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

      <details className="fold" id="receipts" open={show !== 'sales'}>
      <summary><b>Every TSS receipt in the report</b> — {thisYear.length} in {year}; the numbers above are built from these</summary>
      <p className="cap" style={{ marginTop: -4 }}>
        {tabs.map(([k, label, n], i) => (
          <span key={k}>
            {i ? ' · ' : ''}
            {show === k ? <b>{label} ({n})</b> : <Link href={`/tss?show=${k}#receipts`}>{label} ({n})</Link>}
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
      </details>
    </div>
  )
}
