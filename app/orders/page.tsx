// 📋 Orders — open bookings (RCOs) from the STM Outstanding export.
// Advisors see only their own bookings. Aged bookings (> 90 days) are flagged red.
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { advisorUnlinked, fmtDate, getOrders, type OrderRow } from '@/lib/dealer/data'
import Stat from '@/app/_components/Stat'
import ProofUpload from '@/app/_components/ProofUpload'
import { ProofLinks } from '@/app/_components/ProofReview'

export const dynamic = 'force-dynamic'

const AGED = 90
const FLAGS: Array<[keyof OrderRow, string]> = [
  ['down_payment', 'Down payment'],
  ['e_drafter', 'E-Drafter'],
  ['e_excise', 'E-Excise'],
  ['trade_in', 'Trade-in'],
  ['jpj_reg', 'JPJ'],
]

export default async function Orders() {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const unlinked = advisorUnlinked(user)
  const rows = await getOrders(user)

  const matched = rows.filter(o => !!o.matched_chassis).length
  const pendingLoan = rows.filter(o => /loan/i.test(o.order_status ?? '')).length
  const aged = rows.filter(o => (o.aging ?? 0) > AGED).length
  const canUpload = can.uploadProof(user.role)

  return (
    <>
      <h1 className="ph">Orders 📋</h1>
      <p className="cap">Open bookings — matched cars, loan status and how long each has been waiting.</p>

      {unlinked ? (
        <div className="banner info">
          Your account isn’t linked to an advisor name yet — ask the Owner/Manager (Team &amp; Access).
        </div>
      ) : null}

      <div className="grid">
        <Stat label="Open bookings" value={rows.length} />
        <Stat label="Matched to a car" value={matched} />
        <Stat label="Pending loan" value={pendingLoan} />
        <Stat label={`Aged > ${AGED} days`} value={aged} yes={aged > 0} />
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          {unlinked
            ? 'Once your account is linked to your advisor name, your bookings will show here.'
            : 'No open bookings yet — they’ll appear here after the first sync from Drive.'}
        </div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>RCO no</th>
              <th>RCO date</th>
              <th>Model</th>
              <th>Colour</th>
              <th>Matched car</th>
              <th>Customer</th>
              <th>Advisor</th>
              <th>Status</th>
              <th>Flags</th>
              <th>Aging</th>
              <th>Proofs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(o => {
              const isAged = (o.aging ?? 0) > AGED
              const flags = FLAGS.filter(([k]) => o[k] === true)
              return (
                <tr key={o.rco_no}>
                  <td data-label="RCO no">{o.rco_no}</td>
                  <td data-label="RCO date">{fmtDate(o.rco_date)}</td>
                  <td data-label="Model">{o.model_code ?? '—'}</td>
                  <td data-label="Colour">{o.ext_colour ?? '—'}</td>
                  <td data-label="Matched car">{o.matched_chassis ?? <span className="muted">Not matched</span>}</td>
                  <td data-label="Customer">{o.customer_name ?? '—'}</td>
                  <td data-label="Advisor">{o.advisor_name ?? '—'}</td>
                  <td data-label="Status">{o.order_status ? <span className="pill">{o.order_status}</span> : '—'}</td>
                  <td data-label="Flags">
                    {flags.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <span className="dt-flags">
                        {flags.map(([k, label]) => <span key={k} className="pill open">{label}</span>)}
                      </span>
                    )}
                  </td>
                  <td data-label="Aging">
                    {o.aging == null ? '—' : <span className={isAged ? 'dt-aged' : undefined}>{o.aging} days</span>}
                  </td>
                  <td data-label="Proofs">
                    <div className="dt-proofs">
                      <ProofLinks proofs={o.proofs} />
                      {canUpload ? (
                        <ProofUpload
                          rcoNo={o.rco_no}
                          defaultKind="booking_fee"
                          carLabel={[`RCO ${o.rco_no}`, o.model_code, o.customer_name].filter(Boolean).join(' · ')}
                        />
                      ) : null}
                    </div>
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
