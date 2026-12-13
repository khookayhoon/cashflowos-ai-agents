import type { ModelRow } from '@/lib/models'

// Dashboard: the 5 main models + Others — sales, orders (outstanding vs MTD), stock.
export default function ModelBreakdown({ rows, showStock = true }: { rows: ModelRow[]; showStock?: boolean }) {
  const tot = rows.reduce(
    (t, r) => ({ salesYtd: t.salesYtd + r.salesYtd, salesMtd: t.salesMtd + r.salesMtd, ordersOutstanding: t.ordersOutstanding + r.ordersOutstanding, ordersMtd: t.ordersMtd + r.ordersMtd, stock: t.stock + r.stock, freeStock: t.freeStock + r.freeStock }),
    { salesYtd: 0, salesMtd: 0, ordersOutstanding: 0, ordersMtd: 0, stock: 0, freeStock: 0 },
  )
  return (
    <>
      <p className="rowlabel">By model</p>
      <table className="tbl model-tbl">
        <thead>
          <tr>
            <th>Model</th><th>Sales YTD</th><th>Sales MTD</th><th>Orders outstanding</th><th>Orders MTD</th>
            {showStock ? <th>Stock (free)</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.group} className={r.group === 'Others' ? 'others' : ''}>
              <td data-label="Model"><b>{r.group}</b></td>
              <td data-label="Sales YTD">{r.salesYtd}</td>
              <td data-label="Sales MTD">{r.salesMtd}</td>
              <td data-label="Orders outstanding">{r.ordersOutstanding}</td>
              <td data-label="Orders MTD">{r.ordersMtd}</td>
              {showStock ? <td data-label="Stock (free)">{r.stock} ({r.freeStock})</td> : null}
            </tr>
          ))}
          <tr className="total">
            <td data-label="Model"><b>Total</b></td>
            <td data-label="Sales YTD"><b>{tot.salesYtd}</b></td>
            <td data-label="Sales MTD"><b>{tot.salesMtd}</b></td>
            <td data-label="Orders outstanding"><b>{tot.ordersOutstanding}</b></td>
            <td data-label="Orders MTD"><b>{tot.ordersMtd}</b></td>
            {showStock ? <td data-label="Stock (free)"><b>{tot.stock} ({tot.freeStock})</b></td> : null}
          </tr>
        </tbody>
      </table>
    </>
  )
}
