// 🏷️ Stock — every car in stock, in transit or allocated (FDP), plus Toyota's
// allocation plan. Everyone who can open this tab sees ALL stock; Advisors see the
// customer name on tagged stock only for their own bookings ("Tagged" otherwise).
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { fmtDate, getStock } from '@/lib/dealer/data'
import { getStockList, matches, type CarType } from '@/lib/dealer/stock-list'
import { getAdvisors } from '@/lib/advisors'
import Stat from '@/app/_components/Stat'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import StockTagCell from '@/app/_components/StockTagCell'
import { getModelGroupMap } from '@/lib/models'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'

export const dynamic = 'force-dynamic'

const TYPES: CarType[] = ['STOCK', 'IN_TRANSIT', 'FDP']
const TYPE_LABEL: Record<string, string> = { STOCK: 'Ready stock', IN_TRANSIT: 'In transit', FDP: 'FDP' }
const TYPE_PILL: Record<string, string> = { STOCK: 'paid', IN_TRANSIT: 'pending', FDP: 'open' }
const ALLOC_LABEL: Record<string, string> = { FDP: 'FDP', SWAP_OUT: 'Swap out', SWAP_IN: 'Swap in', IN_TRANSIT: 'In transit', STOCK: 'Stock' }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtYm = (m: string | null) => (m ? `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}` : '—')

export default async function Stock({ searchParams }: { searchParams: Promise<{ type?: string; tag?: string; model?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const type = (TYPES as string[]).includes(sp.type ?? '') ? (sp.type as string) : ''
  const tag = ['free', 'tagged', 'out'].includes(sp.tag ?? '') ? (sp.tag as string) : ''
  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  const canTag = user.role === 'owner' || user.role === 'manager'

  const [{ cars: allCars, openBookings, month }, { allocations }, groupMap, adv] = await Promise.all([getStockList(user), getStock(user), getModelGroupMap(), getAdvisors()])
  const modelCounts = emptyCounts()
  for (const c of allCars) modelCounts[c.group]++
  const cars = model ? allCars.filter(c => c.group === model) : allCars
  const isOut = (c: (typeof cars)[number]) => !c.export_rco && !!c.tag && c.tag.kind !== 'order'
  const isFree = (c: (typeof cars)[number]) => !c.rco && !isOut(c)
  const count = (t: string) => cars.filter(c => c.type === t).length
  const free = cars.filter(isFree).length
  const out = cars.filter(isOut).length

  const rows = cars.filter(c => {
    if (type && c.type !== type) return false
    if (tag === 'free' && !isFree(c)) return false
    if (tag === 'tagged' && !c.rco) return false
    if (tag === 'out' && !isOut(c)) return false
    return true
  })
  const short = (n: string | null) => (n ? adv.short(n) : '—')
  const monthLabel = fmtYm(month)

  return (
    <>
      <h1 className="ph">Stock 🏷️</h1>
      <p className="cap">Ready stock, cars on the way and {monthLabel} FDP in one list — sorted by model code.</p>

      <div className="grid">
        <Stat label="Ready stock" value={count('STOCK')} />
        <Stat label="In transit" value={count('IN_TRANSIT')} />
        <Stat label={`FDP ${monthLabel}`} value={count('FDP')} />
        <Stat label="Free (FFS)" value={free} />
        <Stat label="Tagged" value={cars.length - free - out} />
        <Stat label="Transfer out" value={out} />
      </div>

      <ModelPills path="/stock" counts={modelCounts} active={model} params={{ type, tag }} />

      <form className="dt-filter" method="get">
        {model ? <input type="hidden" name="model" value={model} /> : null}
        <label htmlFor="stock-type" className="sr">Stock type</label>
        <select id="stock-type" name="type" defaultValue={type}>
          <option value="">All types</option>
          {TYPES.map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <label htmlFor="stock-tag" className="sr">Free or tagged</label>
        <select id="stock-tag" name="tag" defaultValue={tag}>
          <option value="">Free, tagged &amp; out</option>
          <option value="free">Free stock (FFS)</option>
          <option value="tagged">Tagged to a booking</option>
          <option value="out">Transfer out</option>
        </select>
        <button type="submit" className="btn">Filter</button>
        {type || tag || model ? <Link href="/stock" className="btn ghost">Clear</Link> : null}
      </form>

      {allCars.length === 0 ? (
        <div className="empty">No stock yet — it’ll appear here after the first sync from Drive.</div>
      ) : rows.length === 0 ? (
        <div className="empty">No cars match that filter. <Link href="/stock">Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">{rows.length === cars.length ? `${rows.length} cars` : `${rows.length} of ${cars.length} cars`}</p>
          <div className="tbl-scroll">
          <table className="tbl stock-tbl">
            <thead>
              <tr>
                <th>Type</th><th>Month</th><th>Model</th><th>Model Code</th><th>Colour</th><th>Opt Accy</th><th>Seq #</th>
                <th>Chassis</th><th>Year</th><th>AP</th><th>DI</th><th>Receipt Date</th><th>RCO/Outlet</th><th>Customer Name</th><th>SA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(c => {
                const options = canTag && !c.export_rco && !c.tag
                  ? openBookings.filter(b => matches(c, b)).map(b => ({ rco_no: b.rco_no, label: `${b.rco_no} · ${b.customer_name ?? '—'} · ${short(b.advisor_name)} · ${fmtDate(b.rco_date)}` }))
                  : []
                return (
                  <tr key={c.car_key} className={c.warning ? 'warnrow' : ''}>
                    <td data-label="Type"><span className={`pill ${TYPE_PILL[c.type] ?? ''}`}>{TYPE_LABEL[c.type]}</span></td>
                    <td data-label="Month">{fmtYm(c.month)}</td>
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
                        : canTag ? <StockTagCell carKey={c.car_key} options={options} current={c.tag ? { kind: c.tag.kind, rco_no: c.tag.rco_no, outlet: c.tag.outlet, note: c.tag.note } : null} />
                        : c.tag ? (c.tag.kind === 'order' ? <span className="pill pending">{c.tag.rco_no} · KKH</span> : <span className="pill rejected">{c.tag.kind === 'swap_out' ? 'Swap out' : 'D2D out'} → {c.tag.outlet}</span>)
                        : <span className="muted">Free</span>}
                      {c.warning ? <span className="dt-sub warn-txt">⚠️ {c.warning}</span> : null}
                    </td>
                    <td data-label="Customer Name">{c.rco ? (c.customer ?? <span className="muted">Tagged</span>) : '—'}</td>
                    <td data-label="SA">{c.rco ? short(c.sa) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </>
      )}

      <section className="abox aqua dt-section">
        <div className="abox-h">
          <h2>Toyota allocation plan (FDP)</h2>
          <span className="abox-count">{allocations.length}</span>
        </div>
        <div className="abox-b flush">
          {allocations.length === 0 ? (
            <p className="dt-none">No allocation plan yet — it’ll appear after the first sync from Drive.</p>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Seq</th>
                  <th>Plan date</th>
                  <th>Payment due</th>
                  <th>Model</th>
                  <th>Colour</th>
                  <th>Chassis</th>
                  <th>RCO</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map(a => (
                  <tr key={a.alloc_key}>
                    <td data-label="Type"><span className="pill">{ALLOC_LABEL[(a.fdp_type ?? '').toUpperCase()] ?? a.fdp_type ?? '—'}</span></td>
                    <td data-label="Seq">{a.fdp_seq ?? '—'}</td>
                    <td data-label="Plan date">{fmtDate(a.allocation_plan_date)}</td>
                    <td data-label="Payment due">{fmtDate(a.payment_due_date)}</td>
                    <td data-label="Model"><b>{groupOf(groupMap, a.model_code)}</b> {a.model_code ?? '—'}</td>
                    <td data-label="Colour">{a.colour ?? '—'}</td>
                    <td data-label="Chassis">{a.chassis_no ?? '—'}</td>
                    <td data-label="RCO">{a.rco_no ?? (a.reserved ? 'Reserved' : '—')}</td>
                    <td data-label="Remarks">{a.remarks ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  )
}
