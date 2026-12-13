// A plain list tab: reads `records` filtered to ONE category and shows them with
// open / overdue / done counts. Used by the Cars tabs that don't need anything
// fancier yet (TSS, SSI & NPS, Insurance Renewal, Activities). Customer and
// advisor come from `meta` (m(row,'customer') / m(row,'advisor')).
import { getRecords, m, todayISO } from '@/lib/records'
import Stat from '@/app/_components/Stat'
import { requireUser } from '@/lib/auth'
import { dmy } from '@/lib/fmt-date'

const DONE = ['done', 'closed', 'completed', 'renewed']

export default async function SimpleListTab({
  category,
  title,
  caption,
  emptyLabel,
}: {
  category: string
  title: string
  caption: string
  emptyLabel: string
}) {
  await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const today = todayISO()
  const rows = (await getRecords())
    .filter(r => r.category === category)
    .sort((a, b) => ((a.due_date ?? '9999') < (b.due_date ?? '9999') ? -1 : 1))

  const isDone = (r: (typeof rows)[number]) => DONE.includes((r.status || '').toLowerCase())
  const isOverdue = (r: (typeof rows)[number]) => !!r.due_date && r.due_date < today && !isDone(r)
  const open = rows.filter(r => !isDone(r)).length
  const overdue = rows.filter(isOverdue).length
  const done = rows.filter(isDone).length

  return (
    <>
      <h1 className="ph">{title}</h1>
      <p className="cap">{caption}</p>

      <div className="grid">
        <Stat label="Open" value={open} />
        <Stat label="Overdue" value={overdue} yes={overdue > 0} />
        <Stat label="Done" value={done} />
      </div>

      {rows.length === 0 ? (
        <div className="empty">Nothing here yet — no {emptyLabel} to show.</div>
      ) : (
        <table className="tbl">
          <thead>
            <tr><th>Item</th><th>Customer</th><th>Advisor</th><th>Due</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const od = isOverdue(r)
              return (
                <tr key={r.id}>
                  <td data-label="Item">{r.title}</td>
                  <td data-label="Customer">{m(r, 'customer')}</td>
                  <td data-label="Advisor">{m(r, 'advisor')}</td>
                  <td data-label="Due" style={od ? { color: 'var(--rust)' } : undefined}>
                    {r.due_date ? dmy(r.due_date) : '—'}
                  </td>
                  <td data-label="Status">
                    <span className={`pill ${od ? 'overdue' : (r.status || '').toLowerCase()}`}>
                      {od ? 'overdue' : r.status || '—'}
                    </span>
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
