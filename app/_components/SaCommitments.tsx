import type { SaRow } from '@/lib/sa'
import { MONTHS } from '@/lib/kpi-defs'

// Dashboard: advisor commitments vs actual (Targets & Commitments › SA) + productivity.
const pct = (a: number, b: number | null) => (b ? Math.round((a / b) * 100) : null)

export default function SaCommitments({ rows, month, own = false }: { rows: SaRow[]; month: number; own?: boolean }) {
  const m = MONTHS[month - 1]
  const noMtdCommit = rows.every(r => r.commitMtd == null)
  return (
    <>
      <p className="rowlabel">{own ? 'My commitment' : 'Advisor commitments'} — {m} &amp; year to date</p>
      {noMtdCommit ? <p className="cap" style={{ marginTop: -4 }}>No {m} commitments in the Targets &amp; Commitments sheet yet (SA tab).</p> : null}
      <table className="tbl sa-tbl">
        <thead>
          <tr>
            <th>Advisor</th><th>{m} sales / commit</th><th>{m} bookings / order commit</th>
            <th>YTD sales / commit</th><th>YTD %</th><th>Cars / month vs target</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const mtdPct = pct(r.salesMtd, r.commitMtd)
            const prodBehind = r.productivityTarget != null && r.productivity < r.productivityTarget
            return (
              <tr key={r.short}>
                <td data-label="Advisor"><b>{r.short}</b></td>
                <td data-label={`${m} sales / commit`}>{r.salesMtd} / {r.commitMtd ?? '—'}{mtdPct != null ? <span className={mtdPct < 100 ? 'pct-behind' : 'pct-ok'}> ({mtdPct}%)</span> : null}</td>
                <td data-label={`${m} bookings / order commit`}>{r.ordersMtd} / {r.orderCommitMtd ?? '—'}</td>
                <td data-label="YTD sales / commit">{r.salesYtd} / {r.commitYtd || '—'}</td>
                <td data-label="YTD %">{r.pctYtd == null ? '—' : <span className={r.pctYtd < 100 ? 'pct-behind' : 'pct-ok'}>{r.pctYtd}%</span>}</td>
                <td data-label="Cars / month vs target"><span className={prodBehind ? 'pct-behind' : 'pct-ok'}>{r.productivity}</span> / {r.productivityTarget ?? '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
