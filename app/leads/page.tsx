import { getRecords, m, rm, type Rec } from '@/lib/records'
import AddLeadForm from '@/app/_components/AddLeadForm'
import { requireUser } from '@/lib/auth'
import { getAdvisors } from '@/lib/advisors'
import { LEAD_SOURCES, leadAdvisor, isMyLead } from '@/lib/leads'
import { activityChoices } from '@/lib/activities'

export const dynamic = 'force-dynamic'

// The Leads tab = the sales funnel as columns. Each lead is a `records` row with
// category='lead'; its `status` is the funnel stage. We show FOUR columns:
//   New (new + contacted — both "top of funnel") → Appointment → Closed → Nurture
// so the numbers here match the Dashboard funnel exactly (getFunnel groups
// new+contacted together as "Leads"). Per card: potential RM + next follow-up.
const COLUMNS: { key: string; label: string; statuses: string[] }[] = [
  { key: 'new', label: 'New', statuses: ['new', 'contacted'] },
  { key: 'appointment', label: 'Appointment', statuses: ['appointment'] },
  { key: 'closed', label: 'Closed', statuses: ['closed'] },
  { key: 'nurture', label: 'Nurture', statuses: ['nurture'] },
]

// Potential RM for a lead: prefer the explicit meta.potential, else the amount.
function potential(r: Rec): number {
  const p = r.meta?.potential
  return Number(p ?? r.amount ?? 0)
}

// The next follow-up line: the action (meta.next) + the date it's due, if any.
function nextFollowUp(r: Rec): string {
  const action = m(r, 'next')
  const when = r.due_date ? ` · by ${r.due_date}` : ''
  return action === '—' ? (r.due_date ? `Follow up by ${r.due_date}` : 'No next step set') : `${action}${when}`
}

export default async function Leads() {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const isAdvisor = user.role === 'advisor'
  const [rows, adv] = await Promise.all([getRecords(), getAdvisors()])
  const me = isAdvisor ? adv.short(user.advisor_name) : ''
  // Advisors see only the leads they keyed in; everyone else sees all.
  const leads = rows.filter(r => r.category === 'lead' && (!isAdvisor || isMyLead(r, me)))
  const advisorNames = adv.list.filter(a => a.active && a.short_name.toUpperCase() !== 'OFFICE').map(a => a.short_name)

  return (
    <>
      <h1 className="ph">Leads 🎯</h1>
      <p className="cap">{isAdvisor ? 'Your leads' : 'All leads'}: new → appointment → closed → nurture.</p>

      {isAdvisor && !user.advisor_name ? null : <AddLeadForm sources={LEAD_SOURCES} advisors={isAdvisor ? undefined : advisorNames} activities={activityChoices(rows)} />}

      {leads.length === 0 ? (
        <div className="empty">No leads yet — tap “Add a lead” to key in your first one.</div>
      ) : (
        <div className="cols">
          {COLUMNS.map(col => {
            const inCol = leads.filter(r => col.statuses.includes((r.status || '').toLowerCase()))
            return (
              <div className="col" key={col.key}>
                <h3>
                  {col.label} <span style={{ color: 'var(--dim)' }}>({inCol.length})</span>
                </h3>
                {inCol.length === 0 ? (
                  <p className="kc s" style={{ color: 'var(--dim)' }}>No leads here.</p>
                ) : (
                  inCol.map(r => (
                    <div className="kc" key={r.id}>
                      <p className="t">{r.title}</p>
                      {r.meta?.phone || r.meta?.model ? (
                        <p className="s">{[r.meta?.phone, r.meta?.model].filter(Boolean).join(' · ')}</p>
                      ) : null}
                      {!isAdvisor && leadAdvisor(r) ? <p className="s">Advisor: {leadAdvisor(r)}</p> : null}
                      {potential(r) > 0 ? <p className="s">Potential: {rm(potential(r))}</p> : null}
                      <p className="s">Next: {nextFollowUp(r)}</p>
                    </div>
                  ))
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
