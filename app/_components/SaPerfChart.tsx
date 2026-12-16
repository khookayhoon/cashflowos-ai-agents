// Orders tab › SA performance this month: one column per SA = bookings taken (orders),
// highest to lowest. A thin tick marks the SA's order commitment when the Targets &
// Commitments sheet has one. Plain HTML/CSS — no chart library. Hover a column for the
// numbers; a table view sits underneath.

export type SaPerf = { sa: string; orders: number; orderCommit: number | null }

const pct = (a: number, b: number | null) => (!b ? null : Math.round((a / b) * 100))

export default function SaPerfChart({ rows, month, model, day, daysInMonth, hrefFor, active }: { rows: SaPerf[]; month: string; model: string | null; day?: number; daysInMonth?: number; hrefFor?: (sa: string) => string; active?: string | null }) {
  // Pace = order commitment × days passed ÷ days in month (drawn as a dotted tick once commitments exist).
  const paceOf = (c: number | null) => (c != null && day && daysInMonth ? (c * day) / daysInMonth : null)
  const sorted = [...rows].sort((a, b) => b.orders - a.orders || a.sa.localeCompare(b.sa))
  const max = Math.max(1, ...sorted.flatMap(r => [r.orders, r.orderCommit ?? 0]))
  const h = (v: number) => `${(v / max) * 100}%`
  const total = sorted.reduce((t, r) => t + r.orders, 0)
  const totalCommit = sorted.reduce((t, r) => t + (r.orderCommit ?? 0), 0)
  const hasCommits = sorted.some(r => r.orderCommit != null)

  return (
    <section className="viz-root sap" aria-label={`SA orders, ${month}`}>
      <div className="sap-head">
        <p className="rowlabel" style={{ margin: 0 }}>SA performance — {month} orders{model ? ` (${model})` : ''}</p>
        <div className="sap-legend" aria-hidden="true">
          <span>Total <b>{total}</b>{hasCommits ? <> / {totalCommit} commit</> : null}</span>
          {hasCommits ? <span><i className="sap-key tick-h" />Commit · <i className="sap-key pace-h" />Expected by today</span> : null}{hrefFor ? <span>Click a bar to show that SA’s bookings</span> : null}
        </div>
      </div>
      {!hasCommits ? <p className="cap sap-note">No {month} order commitments in Targets &amp; Commitments (SA tab) yet — commit ticks appear once they’re filled in and synced.</p> : null}

      <div className="sapc" role="list">
        {sorted.map(r => {
          const p = pct(r.orders, r.orderCommit)
          const tip = `${r.sa}: ${r.orders} ${month} orders${r.orderCommit != null ? ` / ${r.orderCommit} commit (${p}%)` : ''}`
          return (
            <a className={`sapc-col${active === r.sa ? ' on' : ''}`} role="listitem" key={r.sa} title={`${tip} — click to show their bookings`} aria-label={tip} href={hrefFor ? hrefFor(r.sa) : undefined}>
              <span className="sapc-plot">
                <span className="sapc-bar" style={{ height: h(r.orders) }}>
                  <span className="sapc-val">{r.orders}</span>
                </span>
                {r.orderCommit != null ? <span className="sapc-tick" style={{ bottom: h(r.orderCommit) }} /> : null}
                {paceOf(r.orderCommit) != null ? <span className="sapc-pace" style={{ bottom: h(paceOf(r.orderCommit)!) }} title="Expected by today" /> : null}
              </span>
              <span className="sapc-name">{r.sa}</span>
              {p != null ? <span className={`sapc-pct ${p < 100 ? 'pct-behind' : 'pct-ok'}`}>{p}%</span> : null}
            </a>
          )
        })}
      </div>

      <details className="sap-table">
        <summary>Show as table</summary>
        <table className="tbl sa-perf-tbl">
          <thead><tr><th>SA</th><th>{month} orders</th><th>Order commit</th><th>%</th></tr></thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.sa}>
                <td data-label="SA"><b>{r.sa}</b></td>
                <td data-label={`${month} orders`}>{r.orders}</td>
                <td data-label="Order commit">{r.orderCommit ?? '—'}</td>
                <td data-label="%">{pct(r.orders, r.orderCommit) != null ? `${pct(r.orders, r.orderCommit)}%` : '—'}</td>
              </tr>
            ))}
            <tr className="sa-perf-total">
              <td data-label="SA"><b>Total</b></td>
              <td data-label={`${month} orders`}><b>{total}</b></td>
              <td data-label="Order commit"><b>{totalCommit || '—'}</b></td>
              <td data-label="%">{pct(total, totalCommit) != null ? `${pct(total, totalCommit)}%` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </section>
  )
}
