import { getRecords, m, rm, type Rec } from '@/lib/records'
import Empty from '@/app/_components/Empty'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getAdvisors } from '@/lib/advisors'

export const dynamic = 'force-dynamic'

// The Customers tab = everyone who's already bought. Each is a `records` row with
// category='customer' — most come from the dealer sync (name only, cars bought,
// models, advisor, last purchase). Advisors see only their own customers.

function owes(r: Rec): number {
  const o = r.meta?.owes
  return Number(o ?? r.amount ?? 0)
}

const fmt = (d: unknown) => {
  const s = typeof d === 'string' ? d : ''
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return '—'
  const [y, mo, da] = s.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, da)).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { q = '' } = await searchParams
  const ownOnly = !can.seeAllDealerData(user.role)
  const mine = (user.advisor_name ?? '').trim().toUpperCase()

  const [rows, adv] = await Promise.all([getRecords(), getAdvisors()])
  let customers = rows.filter(r => r.category === 'customer')
  if (ownOnly) customers = mine ? customers.filter(r => String(r.meta?.advisor ?? '').trim().toUpperCase() === mine) : []
  const needle = q.trim().toLowerCase()
  if (needle) customers = customers.filter(r => [r.title, r.meta?.models, r.meta?.advisor, adv.short(r.meta?.advisor)].some(v => String(v ?? '').toLowerCase().includes(needle)))

  // Owing first, then most recent purchase.
  customers.sort((a, b) => owes(b) - owes(a) || String(b.meta?.last_touch ?? '').localeCompare(String(a.meta?.last_touch ?? '')))
  const shown = customers.slice(0, 300)
  const repeat = customers.filter(r => Number(r.meta?.cars ?? 0) > 1).length

  return (
    <>
      <h1 className="ph">Customers 🤝</h1>
      <p className="cap">{ownOnly ? 'Your customers' : 'Everyone who has bought'} — cars, models, advisor and last purchase.</p>

      {ownOnly && !mine ? (
        <div className="banner info">Your account isn&apos;t linked to an advisor name yet. Ask the Owner or Manager to link it in Team &amp; Access.</div>
      ) : null}

      <div className="grid">
        <div className="stat"><p className="l">Customers</p><p className="v">{customers.length}</p></div>
        <div className="stat"><p className="l">Repeat buyers</p><p className="v">{repeat}</p></div>
      </div>

      <form method="get" className="row-actions" style={{ margin: '14px 0' }}>
        <input name="q" defaultValue={q} placeholder="Search name, model or advisor" aria-label="Search customers" className="login-input" style={{ maxWidth: 320, padding: '8px 11px' }} />
        <button className="btn" type="submit">Search</button>
      </form>

      {customers.length === 0 ? (
        <Empty label="customers" />
      ) : (
        <>
          <table className="tbl">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Cars</th>
                <th>Models</th>
                {ownOnly ? null : <th>Advisor</th>}
                <th>Last purchase</th>
                <th>Owes</th>
                <th>Next action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const owed = owes(r)
                return (
                  <tr key={r.id}>
                    <td data-label="Customer">{r.title}</td>
                    <td data-label="Cars">{r.meta?.cars ?? '—'}</td>
                    <td data-label="Models">{m(r, 'models')}</td>
                    {ownOnly ? null : <td data-label="Advisor">{adv.short(r.meta?.advisor)}</td>}
                    <td data-label="Last purchase">{fmt(r.meta?.last_touch)}</td>
                    <td data-label="Owes">{owed > 0 ? <span className="pill overdue">{rm(owed)}</span> : <span className="pill paid">Nothing</span>}</td>
                    <td data-label="Next action">{m(r, 'next')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {customers.length > shown.length ? <p className="cap">Showing {shown.length} of {customers.length}. Use search to find someone.</p> : null}
        </>
      )}
    </>
  )
}
