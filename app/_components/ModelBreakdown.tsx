import type { ModelRow } from '@/lib/models'

// Dashboard: the 6 main models + Others (+ Unknown if any) — sales vs OAP, orders, stock.
export default function ModelBreakdown({ rows, unknownCodes = [] }: { rows: ModelRow[]; unknownCodes?: { code: string; n: number }[] }) {
  const sum = (k: keyof ModelRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
  const oapTotal = sum('oap')
  const ytdTotal = sum('salesYtd')
  const pctCell = (pct: number | null) => (pct == null ? '—' : <span className={pct < 100 ? 'pct-behind' : 'pct-ok'}>{pct}%</span>)
  return (
    <>
      <p className="rowlabel">By model — 2026 plan (OAP)</p>
      {unknownCodes.length ? (
        <div className="banner warn">
          ⚠️ {unknownCodes.length} model code{unknownCodes.length > 1 ? 's are' : ' is'} not in the Master Reference sheet and counted as <b>Unknown</b>:{' '}
          {unknownCodes.slice(0, 6).map(u => `${u.code} (${u.n})`).join(', ')}{unknownCodes.length > 6 ? '…' : ''}. Add {unknownCodes.length > 1 ? 'them' : 'it'} to the Models tab.
        </div>
      ) : null}
      <table className="tbl model-tbl">
        <thead>
          <tr>
            <th>Model</th><th>OAP</th><th>Sales YTD</th><th>% of OAP</th><th>Sales MTD</th>
            <th>Orders outstanding</th><th>Orders MTD</th><th>Stock (free)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.group} className={r.group === 'Others' ? 'others' : r.group === 'Unknown' ? 'unknown' : ''}>
              <td data-label="Model"><b>{r.group}</b></td>
              <td data-label="OAP">{r.oap ?? '—'}</td>
              <td data-label="Sales YTD">{r.salesYtd}</td>
              <td data-label="% of OAP">{pctCell(r.oapPct)}</td>
              <td data-label="Sales MTD">{r.salesMtd}</td>
              <td data-label="Orders outstanding">{r.ordersOutstanding}</td>
              <td data-label="Orders MTD">{r.ordersMtd}</td>
              <td data-label="Stock (free)">{r.stock} ({r.freeStock})</td>
            </tr>
          ))}
          <tr className="total">
            <td data-label="Model"><b>Total</b></td>
            <td data-label="OAP"><b>{oapTotal || '—'}</b></td>
            <td data-label="Sales YTD"><b>{ytdTotal}</b></td>
            <td data-label="% of OAP"><b>{oapTotal ? pctCell(Math.round((ytdTotal / oapTotal) * 1000) / 10) : '—'}</b></td>
            <td data-label="Sales MTD"><b>{sum('salesMtd')}</b></td>
            <td data-label="Orders outstanding"><b>{sum('ordersOutstanding')}</b></td>
            <td data-label="Orders MTD"><b>{sum('ordersMtd')}</b></td>
            <td data-label="Stock (free)"><b>{sum('stock')} ({sum('freeStock')})</b></td>
          </tr>
        </tbody>
      </table>
    </>
  )
}
