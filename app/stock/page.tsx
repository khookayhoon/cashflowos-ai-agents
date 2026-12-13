// 🏷️ Stock — every car in stock, in transit or allocated (FDP), plus Toyota's
// allocation plan. Everyone who can open this tab sees ALL stock; Advisors see the
// customer name on tagged stock only for their own bookings ("Tagged" otherwise).
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { fmtDate, getStock } from '@/lib/dealer/data'
import Stat from '@/app/_components/Stat'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import { getModelGroupMap } from '@/lib/models'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'

export const dynamic = 'force-dynamic'

const TYPES = ['STOCK', 'IN_TRANSIT', 'FDP'] as const
const TYPE_LABEL: Record<string, string> = { STOCK: 'In stock', IN_TRANSIT: 'In transit', FDP: 'Allocated (FDP)' }
const TYPE_PILL: Record<string, string> = { STOCK: 'paid', IN_TRANSIT: 'pending', FDP: 'open' }
const ALLOC_LABEL: Record<string, string> = { FDP: 'FDP', SWAP_OUT: 'Swap out', SWAP_IN: 'Swap in', IN_TRANSIT: 'In transit', STOCK: 'Stock' }

export default async function Stock({ searchParams }: { searchParams: Promise<{ type?: string; tag?: string; model?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const type = (TYPES as readonly string[]).includes(sp.type ?? '') ? (sp.type as string) : ''
  const tag = sp.tag === 'free' || sp.tag === 'tagged' ? sp.tag : ''

  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  const [{ stock: rawStock, allocations }, groupMap] = await Promise.all([getStock(user), getModelGroupMap()])
  const allStock = rawStock.map(s => ({ ...s, group: groupOf(groupMap, s.model_code) }))
  const modelCounts = emptyCounts()
  for (const s of allStock) modelCounts[s.group]++
  const stock = model ? allStock.filter(s => s.group === model) : allStock
  const count = (t: string) => stock.filter(s => (s.stock_type ?? '').toUpperCase() === t).length
  const free = stock.filter(s => !s.tagged).length
  const tagged = stock.length - free

  const rows = stock.filter(s => {
    if (type && (s.stock_type ?? '').toUpperCase() !== type) return false
    if (tag === 'free' && s.tagged) return false
    if (tag === 'tagged' && !s.tagged) return false
    return true
  })

  return (
    <>
      <h1 className="ph">Stock 🏷️</h1>
      <p className="cap">Cars in stock, on the way, and allocated by Toyota — free or tagged to a booking.</p>

      <div className="grid">
        <Stat label="In stock" value={count('STOCK')} />
        <Stat label="In transit" value={count('IN_TRANSIT')} />
        <Stat label="Allocated / FDP" value={count('FDP')} />
        <Stat label="Free stock (FFS)" value={free} />
        <Stat label="Tagged" value={tagged} />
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
          <option value="">Free &amp; tagged</option>
          <option value="free">Free stock (FFS)</option>
          <option value="tagged">Tagged</option>
        </select>
        <button type="submit" className="btn">Filter</button>
        {type || tag || model ? <Link href="/stock" className="btn ghost">Clear</Link> : null}
      </form>

      {stock.length === 0 ? (
        <div className="empty">No stock yet — it’ll appear here after the first sync from Drive.</div>
      ) : rows.length === 0 ? (
        <div className="empty">No cars match that filter. <Link href="/stock">Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">{rows.length === stock.length ? `${rows.length} cars` : `${rows.length} of ${stock.length} cars`}</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Type</th>
                <th>Model</th>
                <th>Colour</th>
                <th>Chassis</th>
                <th>Year</th>
                <th>Receipt</th>
                <th>DI</th>
                <th>AP</th>
                <th>Tagged to</th>
                <th>RCO</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(s => {
                const t = (s.stock_type ?? '').toUpperCase()
                return (
                  <tr key={s.stock_key}>
                    <td data-label="Type"><span className={`pill ${TYPE_PILL[t] ?? ''}`}>{TYPE_LABEL[t] ?? s.stock_type ?? '—'}</span></td>
                    <td data-label="Model"><b>{s.group}</b> {s.model_code ?? '—'}</td>
                    <td data-label="Colour">{s.ext_colour ?? '—'}</td>
                    <td data-label="Chassis">{s.chassis_no ?? <span className="muted">Not assigned yet</span>}</td>
                    <td data-label="Year">{s.model_year ?? '—'}</td>
                    <td data-label="Receipt">{fmtDate(s.outlet_receipt_date)}</td>
                    <td data-label="DI">{fmtDate(s.di_date)}</td>
                    <td data-label="AP">{fmtDate(s.ap_date)}</td>
                    <td data-label="Tagged to">
                      {s.tagged ? s.tag_label : <span className="muted">{s.tag_label}</span>}
                    </td>
                    <td data-label="RCO">{s.rco_no ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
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
