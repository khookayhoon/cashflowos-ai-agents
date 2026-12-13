// 📋 Orders — open bookings (RCOs) from the STM Outstanding export, split into
//   • MTD         — booked this month (Malaysia time)
//   • Outstanding — booked before this month and still not invoiced
// Advisors see only their own bookings. Aged bookings (> 90 days) are flagged red.
// Matched Chassis/Seq# + AP come from the Stock tab: once a car carries this RCO# (Toyota's
// export or a KKH OS tag), its chassis / FDP seq and AP date show here.
// Status (Pending / Tagged / Registered) is tagged by Owner/Manager; Order Type + Tgt Reg come from the SA.
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { advisorUnlinked, dateKL, fmtDate, getOrders, getRegistrations, type OrderReg, type OrderRow } from '@/lib/dealer/data'
import { getModelGroupMap } from '@/lib/models'
import { getAdvisors } from '@/lib/advisors'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'
import Stat from '@/app/_components/Stat'
import ProofUpload from '@/app/_components/ProofUpload'
import { ProofLinks } from '@/app/_components/ProofReview'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import OrderInputCell from '@/app/_components/OrderInputCell'
import { getStockList } from '@/lib/dealer/stock-list'
import { saCommitments } from '@/lib/sa'
import SaPerfChart, { type SaPerf } from '@/app/_components/SaPerfChart'
import OrderFilters, { type FilterOption } from '@/app/_components/OrderFilters'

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

export default async function Orders({ searchParams }: { searchParams: Promise<{ model?: string; code?: string; sa?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { model: m, code: codeParam, sa: saParam } = await searchParams
  const model: ModelGroup | null = isModelGroup(m) ? m : null
  const unlinked = advisorUnlinked(user)
  const isAdvisor = user.role === 'advisor'
  // Status: Owner/Manager tag it. Order Type + Tgt Reg: the SA keys them in (Advisor view) — read-only here.
  const canTagStatus = user.role === 'owner' || user.role === 'manager'
  const [all, groupMap, adv, stockList] = await Promise.all([
    getOrders(user),
    getModelGroupMap(),
    getAdvisors(),
    isAdvisor ? Promise.resolve(null) : getStockList(user).catch(e => {
      console.warn('[KKH] Orders: could not read stock list:', e?.message)
      return null
    }),
  ])
  const commits = isAdvisor
    ? null
    : await saCommitments().catch(e => {
        console.warn('[KKH] Orders: could not read SA commitments:', e?.message)
        return null
      })

  // RCO# → the car carrying it in the Stock tab (prefer one that already has a chassis).
  type Car = { chassis: string | null; seq: string | null; ap: string | null }
  const carByRco = new Map<string, Car>()
  for (const c of [...(stockList?.cars ?? []), ...(stockList?.nextCars ?? [])]) {
    if (!c.rco) continue
    const prev = carByRco.get(c.rco)
    if (!prev || (!prev.chassis && c.chassis)) carByRco.set(c.rco, { chassis: c.chassis, seq: c.seq, ap: c.ap })
  }
  const carOf = (o: OrderRow): Car | null => {
    const c = carByRco.get(o.rco_no.trim().toUpperCase())
    if (c) return { chassis: c.chassis ?? o.matched_chassis, seq: c.seq ?? o.fdp_seq, ap: c.ap ?? o.ap_date }
    if (o.matched_chassis) return { chassis: o.matched_chassis, seq: o.fdp_seq, ap: o.ap_date }
    return null
  }

  const monthStart = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7) + '-01'
  const monthName = MONTHS[Number(monthStart.slice(5, 7)) - 1]
  const withGroup = all.map(o => ({ ...o, group: groupOf(groupMap, o.model_code) }))
  const counts = emptyCounts()
  for (const o of withGroup) counts[o.group]++
  const rows = model ? withGroup.filter(o => o.group === model) : withGroup
  const isMtd = (o: OrderRow) => !!o.rco_date && o.rco_date >= monthStart
  const mtd = rows.filter(isMtd)
  const outstanding = rows.filter(o => !isMtd(o))

  // Owner view: one list, oldest booking first (rows come from getOrders already sorted by RCO date ↑).
  const byDate = [...rows].sort((a, b) => (a.rco_date ?? '9999').localeCompare(b.rco_date ?? '9999') || a.rco_no.localeCompare(b.rco_no))

  // SA performance this month: bookings taken MTD per SA (follows the model filter, adds up to
  // the MTD card) vs their order commitment from Targets & Commitments › SA.
  const perf = new Map<string, SaPerf>()
  const perfOf = (sa: string) => {
    let p = perf.get(sa)
    if (!p) perf.set(sa, (p = { sa, orders: 0, orderCommit: null }))
    return p
  }
  for (const r of commits?.rows ?? []) perfOf(r.short).orderCommit = r.orderCommitMtd
  for (const o of mtd) perfOf(adv.short(o.advisor_name)).orders++
  const saPerf = [...perf.values()]

  // Quick filters for the bookings list (Model via the pills/dropdown, then Model Code + SA).
  const tally = (vals: string[]) => {
    const c = new Map<string, number>()
    for (const v of vals) c.set(v, (c.get(v) ?? 0) + 1)
    return [...c.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, count]): FilterOption => ({ value, label: value, count }))
  }
  const modelOpts: FilterOption[] = Object.entries(counts).filter(([, n]) => n > 0).map(([g, n]) => ({ value: g, label: g, count: n }))
  const codeOpts = tally(rows.map(o => o.model_code ?? '—'))
  const saOpts = tally(rows.map(o => adv.short(o.advisor_name)))
  const code = codeParam && codeOpts.some(o => o.value === codeParam) ? codeParam : null
  const sa = saParam && saOpts.some(o => o.value === saParam) ? saParam : null
  const listed = byDate.filter(o => (!code || (o.model_code ?? '—') === code) && (!sa || adv.short(o.advisor_name) === sa))

  // Registered? — sales register (reg no. / date) by RCO# or matched chassis, else Toyota's JPJ flag.
  const regs: Map<string, OrderReg> = isAdvisor
    ? new Map()
    : await getRegistrations(rows.map(o => ({ rco_no: o.rco_no, chassis: carOf(o)?.chassis ?? null }))).catch(() => new Map<string, OrderReg>())
  const regOf = (o: OrderRow): OrderReg | null => regs.get(o.rco_no) ?? (o.jpj_reg ? { source: 'jpj', reg_no: null, reg_date: null } : null)

  const matched = rows.filter(o => (isAdvisor ? !!o.matched_chassis : !!carOf(o))).length
  const aged = rows.filter(o => (o.aging ?? 0) > AGED).length
  const canUpload = can.uploadProof(user.role)

  const table = (list: typeof rows) => (
    <div className="tbl-scroll">
    <table className="tbl order-tbl">
      <thead>
        <tr>
          <th>RCO#</th><th>RCO Date</th><th>Model</th><th>Model Code</th><th>Col</th><th>Opt Accy</th><th>Customer</th>
          <th>SA</th><th>Aging</th><th>Order Type</th><th>LoU</th><th>Date Attached</th><th>Status</th><th>Matched Chassis/Seq#</th><th>AP</th><th>Tgt Reg</th>
        </tr>
      </thead>
      <tbody>
        {list.map(o => {
          const isAged = (o.aging ?? 0) > AGED
          const car = carOf(o)
          return (
            <tr key={o.rco_no}>
              <td data-label="RCO#">{o.rco_no}</td>
              <td data-label="RCO Date">{fmtDate(o.rco_date)}</td>
              <td data-label="Model"><b>{o.group}</b></td>
              <td data-label="Model Code">{o.model_code ?? '—'}</td>
              <td data-label="Col">{o.ext_colour ?? '—'}</td>
              <td data-label="Opt Accy">{o.opt_accy ?? <span className="muted">—</span>}</td>
              <td data-label="Customer">{o.customer_name ?? '—'}</td>
              <td data-label="SA">{adv.short(o.advisor_name)}</td>
              <td data-label="Aging">{o.aging == null ? '—' : <span className={isAged ? 'dt-aged' : undefined}>{o.aging} days</span>}</td>
              <td data-label="Order Type">
                <OrderInputCell rcoNo={o.rco_no} field="payment_type" value={o.input.payment_type} editable={false} />
              </td>
              {/* Owner/Manager only look at the LoU here — the SA attaches it from the Advisor view. */}
              <td data-label="LoU">
                <div className="dt-proofs">
                  {o.lou ? (
                    <a className="lou-link" href={`/lou/view/${o.lou.id}`} target="_blank" rel="noopener noreferrer" title={o.lou.file_name ?? 'LoU'}>
                      📄 LoU · <b>{o.lou.finance}</b>
                    </a>
                  ) : o.input.payment_type === 'loan' ? (
                    <span className="lou-need">LoU needed</span>
                  ) : o.input.payment_type ? (
                    <span className="muted">Not needed</span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </div>
              </td>
              <td data-label="Date Attached">{o.lou ? fmtDate(dateKL(o.lou.created_at)) : <span className="muted">—</span>}</td>
              <td data-label="Status">
                <OrderInputCell rcoNo={o.rco_no} field="order_status" value={o.input.order_status} editable={canTagStatus} />
                {(() => {
                  const reg = regOf(o)
                  if (!reg) return null
                  const label = reg.source === 'jpj' ? 'JPJ registered (Toyota)' : `Registered${reg.reg_no ? ` · ${reg.reg_no}` : ''}${reg.reg_date ? ` · ${fmtDate(reg.reg_date)}` : ''}`
                  return <span className={`reg-check${o.input.order_status === 'registered' ? '' : ' todo'}`} title={o.input.order_status === 'registered' ? label : `${label} — tag Status as Registered`}>✓ {label}</span>
                })()}
              </td>
              <td data-label="Matched Chassis/Seq#">
                {car ? (
                  <span>
                    {car.chassis ?? <span className="muted">No chassis yet</span>}
                    {car.seq ? <><br /><span className="cap">Seq {car.seq}</span></> : null}
                  </span>
                ) : <span className="muted">Not matched</span>}
              </td>
              <td data-label="AP">{car?.ap ? fmtDate(car.ap) : <span className="muted">—</span>}</td>
              <td data-label="Tgt Reg">
                <OrderInputCell rcoNo={o.rco_no} field="tgt_reg_date" value={o.input.tgt_reg_date} editable={false} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
    </div>
  )

  const advisorTable = (list: typeof rows) => (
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

  // Advisors keep the original Orders view for now (owner's call); the new columns are Owner-side first.
  const render = isAdvisor ? advisorTable : table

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

      {!isAdvisor && saPerf.length ? <SaPerfChart rows={saPerf} month={monthName} model={model} /> : null}

      {all.length === 0 ? (
        <div className="empty">
          {unlinked ? 'Once your account is linked to your advisor name, your bookings will show here.' : 'No open bookings yet — they’ll appear here after the first sync from Drive.'}
        </div>
      ) : isAdvisor ? (
        <>
          <p className="rowlabel">MTD — booked in {monthName} ({mtd.length})</p>
          {mtd.length ? render(mtd) : <div className="empty">No bookings this month{model ? ` for ${model}` : ''} yet.</div>}
          <p className="rowlabel" style={{ marginTop: 28 }}>Outstanding — booked before {monthName} ({outstanding.length})</p>
          {outstanding.length ? render(outstanding) : <div className="empty">No outstanding bookings{model ? ` for ${model}` : ''}.</div>}
        </>
      ) : (
        <>
          <p className="rowlabel" style={{ marginTop: 28 }}>All open bookings — oldest first ({listed.length}{listed.length !== byDate.length ? ` of ${byDate.length}` : ''})</p>
          <OrderFilters models={modelOpts} codes={codeOpts} sas={saOpts} />
          {listed.length ? render(listed) : <div className="empty">No open bookings match these filters.</div>}
        </>
      )}
    </>
  )
}
