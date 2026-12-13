import type { Situation, SituationRow } from '@/lib/situation'

// Sales tab › Current situation — MTD performance, risk review, and the three month tables.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function Tile({ label, value, sub, bad }: { label: string; value: string | number; sub?: string; bad?: boolean }) {
  return (
    <div className={`kpi-card ${bad ? 'behind' : 'ahead'}`}>
      <p className="kpi-label">{label}</p>
      <div className="kpi-main"><span className="kpi-pct">{value}</span>{sub ? <span className="kpi-sub">{sub}</span> : null}</div>
    </div>
  )
}

const pctCell = (p: number | null) => (p == null ? '—' : <span className={p < 100 ? 'pct-behind' : 'pct-ok'}>{p}%</span>)
const rowClass = (r: SituationRow) => (r.group === 'Others' ? 'others' : r.group === 'Unknown' ? 'unknown' : '')

export default function SalesSituation({ s }: { s: Situation }) {
  const [y, m] = s.month.split('-').map(Number)
  const label = `${MONTHS[m - 1]} ${y}`
  const t = s.total
  const gapTxt = s.forecastGap == null ? '—' : s.forecastGap > 0 ? `+${s.forecastGap}` : String(s.forecastGap)

  return (
    <section className="sit">
      <p className="rowlabel">Current situation — {label}</p>

      <div className="sit-pair">
        <div>
          <h3 className="sit-h">MTD performance</h3>
          <div className="kpi-grid sit-tiles">
            <Tile label="MTD target" value={s.salesTarget ?? '—'} />
            <Tile label="MTD sales (registered)" value={s.sales} />
            <Tile label="Achievement" value={s.achPct == null ? '—' : `${s.achPct}%`} bad={s.achPct != null && s.achPct < 100} />
          </div>
        </div>
        <div>
          <h3 className="sit-h">Risk review</h3>
          <div className="kpi-grid sit-tiles">
            <Tile label="Forecast sales" value={s.forecast} sub={`${s.sales} registered + ${s.taggedToCome} tagged`} />
            <Tile label="Forecast gap" value={gapTxt} bad={s.forecastGap != null && s.forecastGap < 0} />
            <Tile label="Forecast ach." value={s.forecastPct == null ? '—' : `${s.forecastPct}%`} bad={s.forecastPct != null && s.forecastPct < 100} />
          </div>
        </div>
      </div>

      <div className="sit-tables">
        <div className="sit-t">
          <h3 className="sit-h">C/F orders (booked before {MONTHS[m - 1]})</h3>
          <table className="tbl model-tbl">
            <thead><tr><th>Model</th><th>C/F orders</th><th>Convert to sales</th><th>Cancelled</th><th>Σ left</th></tr></thead>
            <tbody>
              {s.rows.map(r => (
                <tr key={r.group} className={rowClass(r)}>
                  <td data-label="Model"><b>{r.group}</b></td>
                  <td data-label="C/F orders">{r.cf}</td>
                  <td data-label="Convert to sales">{r.cfSold}</td>
                  <td data-label="Cancelled">{r.cfCancelled}</td>
                  <td data-label="Σ left"><b>{r.cfLeft}</b></td>
                </tr>
              ))}
              <tr className="total">
                <td data-label="Model"><b>Total</b></td>
                <td data-label="C/F orders"><b>{t.cf}</b></td>
                <td data-label="Convert to sales"><b>{t.cfSold}</b></td>
                <td data-label="Cancelled"><b>{t.cfCancelled}</b></td>
                <td data-label="Σ left"><b>{t.cfLeft}</b></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="sit-t">
          <h3 className="sit-h">MTD orders (booked in {MONTHS[m - 1]})</h3>
          <table className="tbl model-tbl">
            <thead><tr><th>Model</th><th>MTD target</th><th>MTD orders</th><th>%</th><th>Convert to sales</th><th>Cancelled</th><th>Σ left</th></tr></thead>
            <tbody>
              {s.rows.map(r => (
                <tr key={r.group} className={rowClass(r)}>
                  <td data-label="Model"><b>{r.group}</b></td>
                  <td data-label="MTD target">{r.mtdTarget ?? '—'}</td>
                  <td data-label="MTD orders">{r.mtd}</td>
                  <td data-label="%">{pctCell(r.mtdPct)}</td>
                  <td data-label="Convert to sales">{r.mtdSold}</td>
                  <td data-label="Cancelled">{r.mtdCancelled}</td>
                  <td data-label="Σ left"><b>{r.mtdLeft}</b></td>
                </tr>
              ))}
              <tr className="total">
                <td data-label="Model"><b>Total</b></td>
                <td data-label="MTD target"><b>{t.mtdTarget ?? '—'}</b></td>
                <td data-label="MTD orders"><b>{t.mtd}</b></td>
                <td data-label="%"><b>{pctCell(t.mtdPct)}</b></td>
                <td data-label="Convert to sales"><b>{t.mtdSold}</b></td>
                <td data-label="Cancelled"><b>{t.mtdCancelled}</b></td>
                <td data-label="Σ left"><b>{t.mtdLeft}</b></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="sit-t">
          <h3 className="sit-h">Convert to sales (registered in {MONTHS[m - 1]})</h3>
          <table className="tbl model-tbl">
            <thead><tr><th>Model</th><th>From C/F orders</th><th>From MTD orders</th><th>Σ</th></tr></thead>
            <tbody>
              {s.rows.map(r => (
                <tr key={r.group} className={rowClass(r)}>
                  <td data-label="Model"><b>{r.group}</b></td>
                  <td data-label="From C/F orders">{r.cfSold}</td>
                  <td data-label="From MTD orders">{r.mtdSold}</td>
                  <td data-label="Σ"><b>{r.sold}</b></td>
                </tr>
              ))}
              <tr className="total">
                <td data-label="Model"><b>Total</b></td>
                <td data-label="From C/F orders"><b>{t.cfSold}</b></td>
                <td data-label="From MTD orders"><b>{t.mtdSold}</b></td>
                <td data-label="Σ"><b>{t.sold}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p className="sit-note">
        Sale = registered (JPJ reg date). Forecast = registered this month + cars tagged to a booking (ready stock, in transit, FDP allocation), each car once.
        Cancellations are tracked from {s.cancelSince.split('-').reverse().join('/')}. Order targets come from the Targets sheet › Model tab.
      </p>
    </section>
  )
}
