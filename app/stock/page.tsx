// 🏷️ Stock — two sections:
//   ① "FDP <this month> Stock Support and Allocation": ready stock (any month) + in transit
//      + this month's FDP, sorted by model code. Owner/Manager tag bookings or transfers out.
//   ② "FDP <next month>": Toyota's next-month allocation, once its FDPDetails is in Drive.
// Everyone who can open this tab sees ALL stock; Advisors see the customer name on tagged
// stock only for their own bookings ("Tagged" otherwise). A car with no booking = FFS.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { fmtDate } from '@/lib/dealer/data'
import { getStockList, matches, OWN_OUTLET, type CarType, type OpenBooking, type StockCar } from '@/lib/dealer/stock-list'
import { getAdvisors } from '@/lib/advisors'
import Stat from '@/app/_components/Stat'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import StockTagCell from '@/app/_components/StockTagCell'
import StockPlanCell from '@/app/_components/StockPlanCell'
import StockRolloverButton from '@/app/_components/StockRolloverButton'
import { dmy } from '@/lib/fmt-date'
import { isModelGroup, type ModelGroup } from '@/lib/model-defs'

export const dynamic = 'force-dynamic'

const TYPES: CarType[] = ['STOCK', 'IN_TRANSIT', 'FDP']
const TYPE_LABEL: Record<string, string> = { STOCK: 'Ready stock', IN_TRANSIT: 'In transit', FDP: 'FDP', SWAP_IN: 'Swap in (no chassis yet)', MANUAL: 'Only in your sheet' }
const TYPE_PILL: Record<string, string> = { STOCK: 'paid', IN_TRANSIT: 'pending', FDP: 'open', SWAP_IN: 'pending', MANUAL: 'pending' }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const fmtYm = (m: string | null) => (m ? `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}` : '—')
const longYm = (m: string) => `${MONTH[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

// Type shown = the owner's FDP N sheet (FDP, CF-FDP, SWAP, D2D, CF-D2D) when the car is in it, else Toyota's.
const shownType = (c: StockCar) => c.plan_type ?? 'Not set'
const planPill = (t: string) => (/^CF/.test(t) ? 'paid' : /SWAP|D2D/.test(t) ? 'pending' : /^FDP$/.test(t) ? 'open' : TYPE_PILL[t === 'Ready stock' ? 'STOCK' : t === 'In transit' ? 'IN_TRANSIT' : 'FDP'] ?? '')

const isOut = (c: StockCar) => !c.export_rco && !!c.tag && c.tag.kind !== 'order'
const isFfs = (c: StockCar) => !c.rco && !isOut(c)

function CarTable({ rows, canTag, openBookings, outlets, allOutlets, short }: {
  rows: StockCar[]; canTag: boolean; openBookings: OpenBooking[]
  outlets: { code: string; name: string | null }[]; allOutlets: { code: string; name: string | null }[]; short: (n: string | null) => string
}) {
  return (
    <div className="tbl-scroll">
      <table className="tbl stock-tbl">
        <thead>
          <tr>
            <th>Type</th><th>Month</th><th>From</th><th>Model</th><th>Model Code</th><th>Colour</th><th>Opt Accy</th><th>Seq #</th>
            <th>Chassis</th><th>Year</th><th>AP</th><th>DI</th><th>Receipt Date</th><th>RCO/Outlet</th><th>Customer Name</th><th>SA/Outlet</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(c => {
            const out = isOut(c)
            const options = canTag && !c.export_rco && !c.tag
              ? openBookings.filter(b => matches(c, b)).map(b => ({ rco_no: b.rco_no, label: `${b.rco_no} · ${b.customer_name ?? '—'} · ${short(b.advisor_name)} · ${fmtDate(b.rco_date)}` }))
              : []
            return (
              <tr key={c.car_key} className={c.warning ? 'warnrow' : ''}>
                <td data-label="Type" className={c.plan_source ? '' : 'plan-missing'}>
                  {canTag && c.plan_source !== 'sheet'
                    ? <StockPlanCell carKey={c.car_key} outlets={allOutlets} defaultMonth={c.month} current={c.plan_source === 'kkh' ? { type: c.plan_type, from: c.from_code, month: c.plan_month } : null} />
                    : c.plan_source ? <span className={`pill ${planPill(shownType(c))}`} title={`Toyota: ${TYPE_LABEL[c.type]}${c.plan_source === 'kkh' ? ' · set in KKH OS' : ''}`}>{shownType(c)}</span>
                    : <span className="muted" title={`New — Toyota: ${TYPE_LABEL[c.type]}`}>Not set</span>}
                </td>
                <td data-label="Month">{fmtYm(c.plan_month ?? c.month)}</td>
                <td data-label="From" className={c.from_code && c.from_code !== OWN_OUTLET ? 'from-other' : ''} title={c.from_name ?? ''}>{c.from_code ?? '—'}</td>
                <td data-label="Model"><b>{c.group}</b></td>
                <td data-label="Model Code">{c.model_code ?? '—'}</td>
                <td data-label="Colour">{c.colour ?? '—'}</td>
                <td data-label="Opt Accy">{c.opt_accy ?? '—'}</td>
                <td data-label="Seq #">{c.seq ?? '—'}</td>
                <td data-label="Chassis">{c.chassis ?? <span className="muted">Not assigned yet</span>}</td>
                <td data-label="Year">{c.year ?? '—'}</td>
                <td data-label="AP">{fmtDate(c.ap)}</td>
                <td data-label="DI">{fmtDate(c.di)}</td>
                <td data-label="Receipt Date">{fmtDate(c.receipt)}</td>
                <td data-label="RCO/Outlet">
                  {c.export_rco ? <span title="From Toyota's export">{c.export_rco}</span>
                    : canTag ? <StockTagCell carKey={c.car_key} options={options} outlets={outlets} current={c.tag ? { kind: c.tag.kind, rco_no: c.tag.rco_no, outlet: c.tag.outlet, note: c.tag.note } : null} />
                    : c.tag ? (c.tag.kind === 'order' ? <span className="pill pending">{c.tag.rco_no} · KKH</span> : <span className="pill rejected">{c.outlet_code} · {c.tag.kind === 'swap_out' ? 'Swap out' : 'D2D out'}</span>)
                    : <span className="muted">—</span>}
                  {c.warning ? <span className="dt-sub warn-txt">⚠️ {c.warning}</span> : null}
                </td>
                {out ? <td data-label="Customer Name">-</td>
                  : isFfs(c) ? <td data-label="Customer Name" className="ffs">FFS</td>
                  : <td data-label="Customer Name">{c.customer ?? <span className="muted">Tagged</span>}</td>}
                <td data-label="SA/Outlet">{out ? (c.outlet_name ?? c.outlet_code ?? '—') : c.rco ? short(c.sa) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default async function Stock({ searchParams }: { searchParams: Promise<{ type?: string; tag?: string; model?: string; fdp?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const type = typeof sp.type === 'string' ? sp.type.slice(0, 20) : ''
  const tag = ['free', 'tagged', 'out'].includes(sp.tag ?? '') ? (sp.tag as string) : ''
  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  const tab: 'n' | 'n1' = sp.fdp === 'n1' ? 'n1' : 'n'
  const canTag = user.role === 'owner' || user.role === 'manager'

  const [{ cars: nCars, nextCars: n1Cars, openBookings, outlets, allOutlets, month, nextMonth, calendarMonth, needsRollover, swapIn, swapOut, sold, accounting: acc }, adv] = await Promise.all([getStockList(user), getAdvisors()])
  const outletOpts = outlets.map(o => ({ code: o.outlet_code, name: o.outlet_name }))
  const allOutletOpts = allOutlets.map(o => ({ code: o.outlet_code, name: o.outlet_name }))
  const allCars = tab === 'n' ? nCars : n1Cars
  const modelCounts = emptyCounts()
  for (const c of allCars) modelCounts[c.group]++
  const cars = model ? allCars.filter(c => c.group === model) : allCars
  const count = (t: string) => cars.filter(c => c.type === t).length
  const typeOptions = [...new Set(allCars.map(shownType))].sort()
  const free = cars.filter(isFfs).length
  const out = cars.filter(isOut).length
  const rows = cars.filter(c => {
    if (type && shownType(c) !== type) return false
    if (tag === 'free' && !isFfs(c)) return false
    if (tag === 'tagged' && !c.rco) return false
    if (tag === 'out' && !isOut(c)) return false
    return true
  })
  const short = (n: string | null) => (n ? adv.short(n) : '—')
  const cur = longYm(month), nxt = longYm(nextMonth)
  const href = (t: 'n' | 'n1') => {
    const q = new URLSearchParams()
    if (t === 'n1') q.set('fdp', 'n1')
    if (model) q.set('model', model)
    if (type) q.set('type', type)
    if (tag) q.set('tag', tag)
    const qs = q.toString()
    return `/stock${qs ? `?${qs}` : ''}`
  }

  return (
    <>
      <h1 className="ph">Stock 🏷️</h1>
      <p className="cap">Ready stock, cars on the way and FDP allocation — sorted by model code. A car with no booking is FFS.</p>

      {needsRollover ? (
        <div className="banner warn rollover">
          <b>📅 It's {longYm(calendarMonth)} — update all stock before starting the {longYm(calendarMonth)} list.</b>
          <ol>
            <li>Put the latest Toyota exports and your FDP N sheet in the Drive folder, then press Sync now.</li>
            <li>Check every {cur} car is accounted for below: in stock, Swap/D2D out, or Registered/Invoiced.</li>
            <li>Then start the {longYm(calendarMonth)} list: {cur}'s remaining SWAP / D2D / FDP cars become <b>CF-</b>, and the {nxt} FDP joins as N month.</li>
          </ol>
          {canTag ? <StockRolloverButton label={longYm(calendarMonth)} /> : <span className="dt-sub">An Owner or Manager starts the new month.</span>}
        </div>
      ) : null}

      <nav className="stock-tabs" aria-label="FDP month">
        <Link href={href('n')} className={tab === 'n' ? 'on' : ''} aria-current={tab === 'n' ? 'page' : undefined}>
          N month FDP <span>{cur} · {nCars.length}</span>
        </Link>
        <Link href={href('n1')} className={tab === 'n1' ? 'on' : ''} aria-current={tab === 'n1' ? 'page' : undefined}>
          N+1 month FDP <span>{nxt} · {n1Cars.length || 'not received'}</span>
        </Link>
      </nav>

      <div className="grid">
        {tab === 'n' ? <>
          <Stat label="Ready stock" value={count('STOCK')} />
          <Stat label="In transit" value={count('IN_TRANSIT')} />
          <Stat label={`FDP ${fmtYm(month)}`} value={count('FDP')} />
        </> : <Stat label={`FDP ${fmtYm(nextMonth)}`} value={cars.length} />}
        <Stat label="FFS (free)" value={free} />
        <Stat label="Tagged" value={cars.length - free - out} />
        <Stat label="Transfer out" value={out} />
      </div>

      <ModelPills path="/stock" counts={modelCounts} active={model} params={{ type, tag, ...(tab === 'n1' ? { fdp: 'n1' } : {}) }} />

      <form className="dt-filter" method="get">
        {tab === 'n1' ? <input type="hidden" name="fdp" value="n1" /> : null}
        {model ? <input type="hidden" name="model" value={model} /> : null}
        <label htmlFor="stock-type" className="sr">Stock type</label>
        <select id="stock-type" name="type" defaultValue={type}>
          <option value="">All types</option>
          {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <label htmlFor="stock-tag" className="sr">FFS or tagged</label>
        <select id="stock-tag" name="tag" defaultValue={tag}>
          <option value="">FFS, tagged &amp; out</option>
          <option value="free">FFS (free stock)</option>
          <option value="tagged">Tagged to a booking</option>
          <option value="out">Transfer out</option>
        </select>
        <button type="submit" className="btn">Filter</button>
        {type || tag || model ? <Link href={href(tab).split('?')[0] + (tab === 'n1' ? '?fdp=n1' : '')} className="btn ghost">Clear</Link> : null}
      </form>

      <h2 className="stock-h">{tab === 'n' ? `N month FDP — ${cur}` : `N+1 month FDP — ${nxt}`}</h2>
      {allCars.length === 0 ? (
        <div className="empty">{tab === 'n'
          ? 'No stock yet — it’ll appear here after the first sync from Drive.'
          : `Not received yet — when Toyota sends the ${nxt} FDP, put the FDPDetails file in the Drive folder and press Sync now.`}</div>
      ) : rows.length === 0 ? (
        <div className="empty">No cars match that filter. <Link href={href(tab)}>Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">{rows.length === cars.length ? `${rows.length} cars` : `${rows.length} of ${cars.length} cars`}</p>
          <CarTable rows={rows} canTag={canTag} openBookings={openBookings} outlets={outletOpts} allOutlets={allOutletOpts} short={short} />
        </>
      )}

      {tab === 'n' ? (<>
        <p className="acct">
          <b>Stock accounted — {cur}:</b> your sheet {acc.sheetRows} cars = {acc.inList} in the list + {acc.manual} only in your sheet + {acc.out} Swap/D2D out + {acc.sold} Registered/Invoiced
          {acc.notInSheet ? <> · <span className="warn-txt">{acc.notInSheet} new car{acc.notInSheet === 1 ? '' : 's'} not in your sheet yet (Type “Not set”)</span></> : null}
        </p>

        <h2 className="stock-h">Swap/D2D in // Swap/D2D out — {cur}</h2>
        <div className="ledger-pair">
          <div>
            <p className="rowlabel">In · {swapIn.length}</p>
            {swapIn.length ? (
              <table className="tbl ledger-tbl">
                <thead><tr><th>Type</th><th>From</th><th>Seq #</th><th>Model Code</th><th>Colour</th><th>Chassis</th></tr></thead>
                <tbody>{swapIn.map(c => (
                  <tr key={c.car_key}>
                    <td data-label="Type"><span className="pill pending">{c.plan_type ?? 'Swap in'}</span></td>
                    <td data-label="From" title={c.from_name ?? ''}>{c.from_code ?? '—'}</td>
                    <td data-label="Seq #">{c.seq ?? '—'}</td>
                    <td data-label="Model Code">{c.model_code ?? '—'}</td>
                    <td data-label="Colour">{c.colour ?? '—'}</td>
                    <td data-label="Chassis">{c.chassis ?? <span className="muted">Not assigned yet</span>}</td>
                  </tr>))}</tbody>
              </table>
            ) : <p className="dt-none">No Swap/D2D in this month.</p>}
          </div>
          <div>
            <p className="rowlabel">Out · {swapOut.length}</p>
            {swapOut.length ? (
              <table className="tbl ledger-tbl">
                <thead><tr><th>Type</th><th>To</th><th>Seq #</th><th>Model Code</th><th>Colour</th><th>Source</th><th>Note</th></tr></thead>
                <tbody>{swapOut.map(o => (
                  <tr key={o.key}>
                    <td data-label="Type"><span className="pill rejected">{o.kind}</span></td>
                    <td data-label="To">{o.to_code ?? '—'}{o.to_name ? <span className="dt-sub">{o.to_name}</span> : null}</td>
                    <td data-label="Seq #">{o.seq ?? '—'}</td>
                    <td data-label="Model Code">{o.model_code ?? '—'}</td>
                    <td data-label="Colour">{o.colour ?? '—'}</td>
                    <td data-label="Source">{o.source}</td>
                    <td data-label="Note">{o.note ?? '—'}</td>
                  </tr>))}</tbody>
              </table>
            ) : <p className="dt-none">No Swap/D2D out this month.</p>}
          </div>
        </div>

        <h2 className="stock-h">Registered/Invoiced — {cur} · {sold.length}</h2>
        {sold.length ? (
          <div className="tbl-scroll short">
            <table className="tbl stock-tbl">
              <thead><tr><th>Type</th><th>From</th><th>Model</th><th>Model Code</th><th>Chassis</th><th>Customer Name</th><th>SA</th><th>Registered</th><th>Invoiced</th></tr></thead>
              <tbody>{sold.map(x => (
                <tr key={x.chassis}>
                  <td data-label="Type">{x.plan_type ? <span className={`pill ${planPill(x.plan_type)}`}>{x.plan_type}</span> : <span className="muted">—</span>}</td>
                  <td data-label="From">{x.from_code ?? '—'}</td>
                  <td data-label="Model"><b>{x.group}</b></td>
                  <td data-label="Model Code">{x.model_code ?? '—'}</td>
                  <td data-label="Chassis">{x.chassis}</td>
                  <td data-label="Customer Name">{x.customer ?? <span className="muted">—</span>}</td>
                  <td data-label="SA">{short(x.advisor_name)}</td>
                  <td data-label="Registered">{dmy(x.reg_date)}</td>
                  <td data-label="Invoiced">{dmy(x.invoice_date)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        ) : <p className="dt-none">Nothing registered or invoiced yet this month.</p>}
      </>) : null}
    </>
  )
}
