// 👉 Your Cash In tab — money coming IN. Reads `records` where category='cash_in'.
// Dealer sales arrive from the sync as two rows per car: the customer payment
// (received) and, for financed cars, the bank disbursement — which stays
// "waiting" until Admin checks the advisor's proof and marks it received.
import { getRecords, rm, m, todayISO } from '@/lib/records'
import Empty from '@/app/_components/Empty'
import Stat from '@/app/_components/Stat'
import { requireUser } from '@/lib/auth'
import { getAdvisors } from '@/lib/advisors'

export const dynamic = 'force-dynamic'

const WAITING = ['waiting', 'unpaid', 'overdue', 'pending']

const fmt = (d: string | null) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return '—'
  const [y, mo, da] = d.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, da)).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
// Money date in Malaysia time: due_date if set, else the day it was recorded.
const dayOf = (r: { due_date: string | null; created_at: string }) =>
  r.due_date ?? new Date(new Date(r.created_at).getTime() + 8 * 3600_000).toISOString().slice(0, 10)

export default async function CashIn({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireUser(['owner', 'manager', 'executive', 'admin'])
  const { month: monthParam } = await searchParams
  const [all, adv] = await Promise.all([getRecords(), getAdvisors()])
  const rows = all.filter(r => r.category === 'cash_in')

  const isWaiting = (r: (typeof rows)[number]) => WAITING.includes((r.status || '').toLowerCase())
  const waitingRows = rows.filter(isWaiting).sort((a, b) => dayOf(a).localeCompare(dayOf(b)))
  const received = rows.filter(r => !isWaiting(r))

  const sum = (list: typeof rows) => list.reduce((s, r) => s + Number(r.amount || 0), 0)
  const bankWaiting = waitingRows.filter(r => r.meta?.kind === 'bank_disbursement')

  const months = [...new Set(received.map(r => dayOf(r).slice(0, 7)))].sort().reverse()
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : months[0] ?? todayISO().slice(0, 7)
  const monthRows = received.filter(r => dayOf(r).startsWith(month)).sort((a, b) => dayOf(b).localeCompare(dayOf(a)))
  const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' })

  return (
    <>
      <h1 className="ph">Cash In 💰</h1>
      <p className="cap">Money coming in — what&apos;s still to collect, and what&apos;s received.</p>

      <div className="grid">
        <Stat label="Received (all)" value={rm(sum(received))} />
        <Stat label={`Received — ${monthLabel(month)}`} value={rm(sum(monthRows))} />
        <Stat label="Waiting on banks" value={rm(sum(bankWaiting))} yes={bankWaiting.length > 0} href="/sales" />
        <Stat label="Other money waiting" value={rm(sum(waitingRows) - sum(bankWaiting))} />
      </div>

      {rows.length === 0 ? (
        <Empty label="money-in" />
      ) : (
        <>
          <p className="rowlabel">Still to collect ({waitingRows.length})</p>
          {waitingRows.length === 0 ? (
            <div className="empty">Nothing waiting — every payment is received. 🎉</div>
          ) : (
            <>
              <p className="cap" style={{ marginTop: -4 }}>
                Bank disbursements turn received when an advisor uploads proof on the Sales tab and Admin marks it received.
              </p>
              <table className="tbl">
                <thead><tr><th>What</th><th>Customer</th><th>Advisor</th><th>Invoiced</th><th>Amount</th></tr></thead>
                <tbody>
                  {waitingRows.map(r => (
                    <tr key={r.id}>
                      <td data-label="What">{r.title}</td>
                      <td data-label="Customer">{m(r, 'customer')}</td>
                      <td data-label="Advisor">{adv.short(r.meta?.advisor)}</td>
                      <td data-label="Invoiced">{fmt(dayOf(r))}{r.due_date && r.due_date < todayISO() && r.meta?.kind !== 'bank_disbursement' ? <span className="pill overdue" style={{ marginLeft: 6 }}>overdue</span> : null}</td>
                      <td data-label="Amount">{rm(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <p className="rowlabel" style={{ marginTop: 28 }}>Received</p>
          <form method="get" className="row-actions" style={{ marginBottom: 10 }}>
            <label className="cap" htmlFor="month">Month</label>
            <select id="month" name="month" defaultValue={month} className="role-select">
              {months.map(ym => <option key={ym} value={ym}>{monthLabel(ym)}</option>)}
            </select>
            <button className="btn ghost" type="submit">Show</button>
          </form>
          {monthRows.length === 0 ? (
            <div className="empty">Nothing received in {monthLabel(month)}.</div>
          ) : (
            <table className="tbl">
              <thead><tr><th>What</th><th>Customer</th><th>Date</th><th>Note</th><th>Amount</th></tr></thead>
              <tbody>
                {monthRows.map(r => (
                  <tr key={r.id}>
                    <td data-label="What">{r.title}</td>
                    <td data-label="Customer">{m(r, 'customer')}</td>
                    <td data-label="Date">{fmt(dayOf(r))}</td>
                    <td data-label="Note">
                      {r.meta?.kind === 'bank_disbursement'
                        ? r.meta?.verified_proof_id ? 'Bank paid — proof checked' : r.meta?.assumed_received ? 'Bank paid (before 1 Dec 2026)' : 'Bank paid'
                        : r.meta?.kind === 'customer_portion' ? 'Customer payment' : '—'}
                    </td>
                    <td data-label="Amount">{rm(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  )
}
