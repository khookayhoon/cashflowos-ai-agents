// 📋 Orders — open bookings (RCOs) from the STM Outstanding export, split into
//   • MTD         — booked this month (Malaysia time)
//   • Outstanding — booked before this month and still not invoiced
// Advisors see only their own bookings. Aged bookings (> 90 days) are flagged red.
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { advisorUnlinked, fmtDate, getOrders, type OrderRow } from '@/lib/dealer/data'
import { getModelGroupMap } from '@/lib/models'
import { getAdvisors } from '@/lib/advisors'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'
import Stat from '@/app/_components/Stat'
import ProofUpload from '@/app/_components/ProofUpload'
import { ProofLinks } from '@/app/_components/ProofReview'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'

export const dynamic = 'force-dynamic'

const AGED = 90
const FLAGS: Array<[keyof OrderRow, string]> = [
  ['down_payment', 'Down payment'],
  ['e_drafter', 'E-Drafter'],
  ['e_excise', 'E-Excise'],
  ['trade_in', 'Trade-in'],
  ['jpj_reg', 'JPJ'],
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export default async function Orders({ searchParams }: { searchParams: Promise<{ model?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { model: m } = await searchParams
  const model: ModelGroup | null = isModelGroup(m) ? m : null
  const unlinked = advisorUnlinked(user)
  const [all, groupMap, adv] = await Promise.all([getOrders(user), getModelGroupMap(), getAdvisors()])

  const monthStart = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7) + '-01'
  const monthName = MONTHS[Number(monthStart.slice(5, 7)) - 1]
  const withGroup = all.map(o => ({ ...o, group: groupOf(groupMap, o.model_code) }))
  const counts = emptyCounts()
  for (const o of withGroup) counts[o.group]++
  const rows = model ? withGroup.filter(o => o.group === model) : withGroup
  const isMtd = (o: OrderRow) => !!o.rco_date && o.rco_date >= monthStart
  const mtd = rows.filter(isMtd)
  const outstanding = rows.filter(o => !isMtd(o))

  const matched = rows.filter(o => !!o.matched_chassis).length
  const aged = rows.filter(o => (o.aging ?? 0) > AGED).length
  const canUpload = can.uploadProof(user.role)

  const table = (list: typeof rows) => (
    <table className="tbl">
      <thead>
        <tr>
          <th>RCO no</th><th>RCO date</th><th>Model</th><th>Colour</th><th>Matched car</th><th>Customer</th>
          <th>Advisor</th><th>Status</th><th>Flags</th><th>Aging</th><th>Proofs</th>
        </tr>
      </thead>
      <tbody>
        {list.map(o => {
          const isAged = (o.aging ?? 0) > AGED
          const flags = FLAGS.filter(([k]) => o[k] === true)
          return (
            <tr key={o.rco_no}>
              <td data-label="RCO no">{o.rco_no}</td>
              <td data-label="RCO date">{fmtDate(o.rco_date)}</td>
              <td data-label="Model"><b>{o.group}</b><br /><span className="cap">{o.model_code ?? '—'}</span></td>
              <td data-label="Colour">{o.ext_colour ?? '—'}</td>
              <td data-label="Matched car">{o.matched_chassis ?? <span className="muted">Not matched</span>}</td>
              <td data-label="Customer">{o.customer_name ?? '—'}</td>
              <td data-label="Advisor">{adv.short(o.advisor_name)}</td>
              <td data-label="Status">{o.order_status ? <span className="pill">{o.order_status}</span> : '—'}</td>
              <td data-label="Flags">
                {flags.length === 0 ? <span className="muted">—</span> : (
                  <span className="dt-flags">{flags.map(([k, label]) => <span key={k} className="pill open">{label}</span>)}</span>
                )}
              </td>
              <td data-label="Aging">{o.aging == null ? '—' : <span className={isAged ? 'dt-aged' : undefined}>{o.aging} days</span>}</td>
              <td data-label="Proofs">
                <div className="dt-proofs">
                  <ProofLinks proofs={o.proofs} />
                  {canUpload ? (
                    <ProofUpload rcoNo={o.rco_no} defaultKind="booking_fee" carLabel={[`RCO ${o.rco_no}`, o.model_code, o.customer_name].filter(Boolean).join(' · ')} />
                  ) : null}
                </div>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  return (
    <>
      <h1 className="ph">Orders 📋</h1>
      <p className="cap">Open bookings — <b>MTD</b> (booked this month) and <b>Outstanding</b> (booked before this month, not yet invoiced).</p>

      {unlinked ? <div className="banner info">Your account isn’t linked to an advisor name yet — ask the Owner/Manager (Team &amp; Access).</div> : null}

      <ModelPills path="/orders" counts={counts} active={model} />

      <div className="grid">
        <Stat label={`MTD (${monthName})`} value={mtd.length} />
        <Stat label="Outstanding" value={outstanding.length} />
        <Stat label="Matched to a car" value={matched} />
        <Stat label={`Aged > ${AGED} days`} value={aged} yes={aged > 0} />
      </div>

      {all.length === 0 ? (
        <div className="empty">
          {unlinked ? 'Once your account is linked to your advisor name, your bookings will show here.' : 'No open bookings yet — they’ll appear here after the first sync from Drive.'}
        </div>
      ) : (
        <>
          <p className="rowlabel">MTD — booked in {monthName} ({mtd.length})</p>
          {mtd.length ? table(mtd) : <div className="empty">No bookings this month{model ? ` for ${model}` : ''} yet.</div>}
          <p className="rowlabel" style={{ marginTop: 28 }}>Outstanding — booked before {monthName} ({outstanding.length})</p>
          {outstanding.length ? table(outstanding) : <div className="empty">No outstanding bookings{model ? ` for ${model}` : ''}.</div>}
        </>
      )}
    </>
  )
}
