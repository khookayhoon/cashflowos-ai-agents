import type { CarStatus, Situation, SituationRow } from '@/lib/situation'
import { dmy, dmyTime } from '@/lib/fmt-date'

// Sales tab › Convert to sales by model (registered this month + where the forecast cars come from)
// and the forecast list. The boxes on top live in app/sales/page.tsx; order tables live on the Orders tab.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const rowClass = (r: SituationRow) => (r.group === 'Others' ? 'others' : r.group === 'Unknown' ? 'unknown' : '')

const STATUS_ORDER: CarStatus[] = ['Ready stock', 'In transit', 'FDP allocation', 'Matched (STM)', 'Tagged in KKH OS', 'Pending transfer']
const fmt = (d: string | null) => dmy(d)

export default function SalesSituation({ s, shortName }: { s: Situation; shortName: (full: string | null) => string }) {
  const [y, m] = s.month.split('-').map(Number)
  const label = `${MONTHS[m - 1]} ${y}`
  const t = s.total
  // Forecast cars by where the car is: ready stock · in transit · other (FDP allocation, matched in STM, tagged in KKH OS).
  const kind = (st: CarStatus) => (st === 'Ready stock' ? 'ready' : st === 'In transit' ? 'transit' : 'other')
  const cnt = (g: string | null, k: 'ready' | 'transit' | 'other') => s.forecastList.filter(c => (g == null || c.group === g) && kind(c.status) === k).length

  return (
    <section className="sit">
      <p className="rowlabel">Convert to sales by model · registered this month and cars on the way</p>
      <div className="tss-page">
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY MODEL</span></div>
            <span className="lb-title">Convert to sales · {label}</span>
          </header>
          <table className="tbl model-tbl">
            <thead><tr><th>Model</th><th>From C/F orders</th><th>From MTD orders</th><th>Σ registered</th><th>Ready stock</th><th>In transit</th><th>FDP / matched</th><th>Forecast</th></tr></thead>
            <tbody>
              {s.rows.map(r => (
                <tr key={r.group} className={rowClass(r)}>
                  <td data-label="Model"><b>{r.group}</b></td>
                  <td data-label="From C/F orders">{r.cfSold}</td>
                  <td data-label="From MTD orders">{r.mtdSold}</td>
                  <td data-label="Σ registered"><b>{r.sold}</b></td>
                  <td data-label="Ready stock">{cnt(r.group, 'ready') || <span className="muted">—</span>}</td>
                  <td data-label="In transit">{cnt(r.group, 'transit') || <span className="muted">—</span>}</td>
                  <td data-label="FDP / matched">{cnt(r.group, 'other') || <span className="muted">—</span>}</td>
                  <td data-label="Forecast"><b>{r.forecast}</b></td>
                </tr>
              ))}
              <tr className="total">
                <td data-label="Model"><b>Total</b></td>
                <td data-label="From C/F orders"><b>{t.cfSold}</b></td>
                <td data-label="From MTD orders"><b>{t.mtdSold}</b></td>
                <td data-label="Σ registered"><b>{t.sold}</b></td>
                <td data-label="Ready stock"><b>{cnt(null, 'ready')}</b></td>
                <td data-label="In transit"><b>{cnt(null, 'transit')}</b></td>
                <td data-label="FDP / matched"><b>{cnt(null, 'other')}</b></td>
                <td data-label="Forecast"><b>{t.forecast}</b></td>
              </tr>
            </tbody>
          </table>
          <p className="lb-note model-note">Sale = registered (JPJ reg date). Forecast = registered + open orders with a car linked (ready stock, in transit, FDP / matched), each order once.</p>
        </section>
      </div>
      <details className="sit-list fold">
        <summary>
          <b>Forecast — {s.forecastList.length} open orders with a car linked</b>
          <span className="dt-sub">{STATUS_ORDER.map(st => [st, s.forecastList.filter(c => c.status === st).length] as const).filter(([, n]) => n).map(([st, n]) => `${st} ${n}`).join(' · ') || 'none yet'}</span>
        </summary>
        {s.orphanTags ? <div className="banner warn">⚠️ {s.orphanTags} car{s.orphanTags > 1 ? 's are' : ' is'} tagged to a booking number that isn’t in the STM Outstanding export — check the booking or re-export STM.</div> : null}
        {s.forecastList.length ? (
          <table className="tbl">
            <thead><tr><th>Car</th><th>Booking</th><th>Booked</th><th>Model</th><th>Advisor</th><th>Customer</th><th>Chassis</th></tr></thead>
            <tbody>
              {s.forecastList.map(c => (
                <tr key={c.rco_no}>
                  <td data-label="Car"><span className={`pill ${c.status === 'Ready stock' ? 'paid' : c.status === 'In transit' ? 'pending' : 'waiting'}`}>{c.status}</span>{c.registered ? <span className="dt-sub">JPJ registered</span> : null}</td>
                  <td data-label="Booking">{c.rco_no}</td>
                  <td data-label="Booked">{fmt(c.rco_date)}</td>
                  <td data-label="Model">{c.group}</td>
                  <td data-label="Advisor">{shortName(c.advisor_name)}</td>
                  <td data-label="Customer">{c.customer_name ?? '—'}</td>
                  <td data-label="Chassis">{c.chassis ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="dt-none">No open booking has a car linked yet.</p>}
      </details>
    </section>
  )
}
