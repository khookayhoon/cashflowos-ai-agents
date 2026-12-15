// 👉 TSS tab (Cars) — Toyota Service Savers prepaid packages, filled by the Drive sync
// from the portal's prepaid report (records where category='tss'; details in meta).
// Advisors see only the packages they sold.
import { getRecords, rm } from '@/lib/records'
import Stat from '@/app/_components/Stat'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { sameAdvisor, todayKL } from '@/lib/dealer/data'
import { dmy } from '@/lib/fmt-date'

export const dynamic = 'force-dynamic'

export default async function Tss() {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const seeAll = can.seeAllDealerData(user.role)
  const today = todayKL()
  const year = today.slice(0, 4)
  const month = today.slice(0, 7)
  const in30 = new Date(Date.parse(today + 'T00:00:00Z') + 30 * 86400_000).toISOString().slice(0, 10)

  const rows = (await getRecords())
    .filter(r => r.category === 'tss')
    .filter(r => seeAll || sameAdvisor(r.meta?.advisor_short, user.advisor_name) || sameAdvisor(r.meta?.advisor_full, user.advisor_name))
    .sort((a, b) => String(b.meta?.or_date ?? '').localeCompare(String(a.meta?.or_date ?? '')))

  const orDate = (r: (typeof rows)[number]) => String(r.meta?.or_date ?? '')
  const ytd = rows.filter(r => orDate(r).startsWith(year))
  const mtd = rows.filter(r => orDate(r).startsWith(month))
  const active = rows.filter(r => !r.due_date || r.due_date >= today)
  const expiring = active.filter(r => r.due_date && r.due_date <= in30)

  return (
    <>
      <h1 className="ph">TSS 🔧</h1>
      <p className="cap">
        Toyota Service Savers prepaid packages sold{seeAll ? '' : ' by you'} — from the portal&apos;s prepaid report in Drive.
      </p>

      <div className="grid">
        <Stat label={`Sold ${year}`} value={ytd.length} />
        <Stat label="Sold this month" value={mtd.length} />
        <Stat label="Value sold this year" value={rm(ytd.reduce((s, r) => s + Number(r.amount || 0), 0))} />
        <Stat label="Expiring in 30 days" value={expiring.length} yes={expiring.length > 0} />
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          No TSS packages yet — drop the portal&apos;s prepaid (TSS) report into the Drive folder and sync.
        </div>
      ) : (
        <table className="tbl">
          <thead>
            <tr><th>Sold</th><th>Customer</th><th>Car</th><th>Advisor</th><th>Amount</th><th>Valid till</th></tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const expired = !!r.due_date && r.due_date < today
              const soon = !expired && !!r.due_date && r.due_date <= in30
              return (
                <tr key={r.id}>
                  <td data-label="Sold">{dmy(orDate(r))}</td>
                  <td data-label="Customer">{r.meta?.customer ?? '—'}</td>
                  <td data-label="Car">{r.title}</td>
                  <td data-label="Advisor">{r.meta?.advisor ?? '—'}</td>
                  <td data-label="Amount">{rm(r.amount)}</td>
                  <td data-label="Valid till">
                    {r.due_date ? dmy(r.due_date) : '—'}
                    {expired ? <span className="pill overdue" style={{ marginLeft: 6 }}>expired</span> : null}
                    {soon ? <span className="pill waiting" style={{ marginLeft: 6 }}>expiring</span> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </>
  )
}
