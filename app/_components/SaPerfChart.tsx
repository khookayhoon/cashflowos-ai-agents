// Orders tab › SA performance this month as a horizontal grouped bar chart:
// per SA, bookings taken (orders) and cars invoiced (sales), with a commit tick when the
// Targets & Commitments sheet has one. Same scale (cars), one axis. Plain HTML/CSS — no
// chart library. Hover any row for the full numbers; a table view sits underneath.

export type SaPerf = { sa: string; orders: number; orderCommit: number | null; sales: number | null; salesCommit: number | null; open: number }

const pct = (a: number | null, b: number | null) => (a == null || !b ? null : Math.round((a / b) * 100))

export default function SaPerfChart({ rows, month, model }: { rows: SaPerf[]; month: string; model: string | null }) {
  const max = Math.max(1, ...rows.flatMap(r => [r.orders, r.sales ?? 0, r.orderCommit ?? 0, r.salesCommit ?? 0]))
  const w = (v: number) => `${(v / max) * 100}%`
  const total = (f: (p: SaPerf) => number | null) => rows.reduce((t, p) => t + (f(p) ?? 0), 0)
  const hasCommits = rows.some(r => r.orderCommit != null || r.salesCommit != null)

  return (
    <section className="viz-root sap" aria-label={`SA performance, ${month}`}>
      <div className="sap-head">
        <p className="rowlabel" style={{ margin: 0 }}>SA performance — {month}{model ? ` (${model} bookings)` : ''}</p>
        <div className="sap-legend" aria-hidden="true">
          <span><i className="sap-key s1" />{month} orders <b>{total(r => r.orders)}</b></span>
          <span><i className="sap-key s2" />{month} sales <b>{total(r => r.sales)}</b></span>
          {hasCommits ? <span><i className="sap-key tick" />Commit</span> : null}
        </div>
      </div>
      {!hasCommits ? <p className="cap sap-note">No {month} commitments in Targets &amp; Commitments (SA tab) yet — commit ticks appear once they’re filled in and synced.</p> : null}

      <div className="sap-chart" role="list">
        {rows.map(r => {
          const op = pct(r.orders, r.orderCommit)
          const sp = pct(r.sales, r.salesCommit)
          const tip = [
            `${r.sa}`,
            `${month} orders: ${r.orders}${r.orderCommit != null ? ` / ${r.orderCommit} commit (${op}%)` : ''}`,
            `${month} sales: ${r.sales ?? '—'}${r.salesCommit != null ? ` / ${r.salesCommit} commit (${sp}%)` : ''}`,
            `Open bookings: ${r.open}`,
          ].join('\n')
          return (
            <div className="sap-row" role="listitem" key={r.sa} title={tip} aria-label={tip.replace(/\n/g, ', ')} tabIndex={0}>
              <span className="sap-name">{r.sa}</span>
              <div className="sap-bars">
                <div className="sap-track">
                  <span className="sap-bar s1" style={{ width: w(r.orders) }} />
                  <span className="sap-val">{r.orders}{op != null ? <em className={op < 100 ? 'pct-behind' : 'pct-ok'}> {op}%</em> : null}</span>
                  {r.orderCommit != null ? <span className="sap-tick" style={{ left: w(r.orderCommit) }} /> : null}
                </div>
                <div className="sap-track">
                  <span className="sap-bar s2" style={{ width: w(r.sales ?? 0) }} />
                  <span className="sap-val">{r.sales ?? '—'}{sp != null ? <em className={sp < 100 ? 'pct-behind' : 'pct-ok'}> {sp}%</em> : null}</span>
                  {r.salesCommit != null ? <span className="sap-tick" style={{ left: w(r.salesCommit) }} /> : null}
                </div>
              </div>
              <span className="sap-open">{r.open} open</span>
            </div>
          )
        })}
      </div>

      <details className="sap-table">
        <summary>Show as table</summary>
        <table className="tbl sa-perf-tbl">
          <thead>
            <tr>
              <th>SA</th><th>{month} orders</th><th>Order commit</th><th>%</th>
              <th>{month} sales</th><th>Sales commit</th><th>%</th><th>Open bookings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(p => (
              <tr key={p.sa}>
                <td data-label="SA"><b>{p.sa}</b></td>
                <td data-label={`${month} orders`}>{p.orders}</td>
                <td data-label="Order commit">{p.orderCommit ?? '—'}</td>
                <td data-label="Orders %">{pct(p.orders, p.orderCommit) ?? '—'}{pct(p.orders, p.orderCommit) != null ? '%' : ''}</td>
                <td data-label={`${month} sales`}>{p.sales ?? '—'}</td>
                <td data-label="Sales commit">{p.salesCommit ?? '—'}</td>
                <td data-label="Sales %">{pct(p.sales, p.salesCommit) ?? '—'}{pct(p.sales, p.salesCommit) != null ? '%' : ''}</td>
                <td data-label="Open bookings">{p.open}</td>
              </tr>
            ))}
            <tr className="sa-perf-total">
              <td data-label="SA"><b>Total</b></td>
              <td data-label={`${month} orders`}><b>{total(p => p.orders)}</b></td>
              <td data-label="Order commit"><b>{total(p => p.orderCommit) || '—'}</b></td>
              <td data-label="Orders %">{pct(total(p => p.orders), total(p => p.orderCommit)) ?? '—'}</td>
              <td data-label={`${month} sales`}><b>{total(p => p.sales)}</b></td>
              <td data-label="Sales commit"><b>{total(p => p.salesCommit) || '—'}</b></td>
              <td data-label="Sales %">{pct(total(p => p.sales), total(p => p.salesCommit)) ?? '—'}</td>
              <td data-label="Open bookings"><b>{total(p => p.open)}</b></td>
            </tr>
          </tbody>
        </table>
      </details>
    </section>
  )
}
