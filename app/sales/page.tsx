// 🚗 Sales — invoiced cars from the Toyota portal exports (synced from Drive).
// Advisors see only their own sales. No money columns (owner decision) — the
// bank-disbursement status shows whether the loan money has landed.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { PROOF_LABEL } from '@/lib/dealer/types'
import {
  advisorUnlinked,
  DISBURSEMENT_LABEL,
  filterSales,
  fmtDate,
  fmtMonth,
  getPendingProofs,
  getSales,
  todayKL,
  type Disbursement,
} from '@/lib/dealer/data'
import Stat from '@/app/_components/Stat'
import ProofUpload from '@/app/_components/ProofUpload'
import ProofReview, { ProofLinks } from '@/app/_components/ProofReview'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import { getModelGroupMap } from '@/lib/models'
import { getAdvisors } from '@/lib/advisors'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'
import { getSituation } from '@/lib/situation'
import SalesSituation from '@/app/_components/SalesSituation'

export const dynamic = 'force-dynamic'

const MAX_ROWS = 300
const PILL: Record<Disbursement, string> = { cash: '', before_cutoff: 'paid', received: 'paid', submitted: 'pending', awaiting: 'waiting' }
const rmFmt = (n: number) => 'RM ' + Number(n || 0).toLocaleString('en-MY', { maximumFractionDigits: 2 })

export default async function Sales({ searchParams }: { searchParams: Promise<{ q?: string; month?: string; model?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor', 'admin'])
  const sp = await searchParams
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 80) : ''
  const month = typeof sp.month === 'string' && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : ''

  const unlinked = advisorUnlinked(user)
  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  // Month situation: management only (Owner, Manager, Executive).
  const showSituation = ['owner', 'manager', 'executive'].includes(user.role)
  const [all, pending, groupMap, adv, situation] = await Promise.all([
    getSales(user), getPendingProofs(user), getModelGroupMap(), getAdvisors(),
    showSituation ? getSituation().catch(e => { console.error('[KKH] situation:', e); return null }) : Promise.resolve(null),
  ])

  const today = todayKL()
  const year = today.slice(0, 4)
  const thisMonth = today.slice(0, 7)
  // A sale counts in the month the car was REGISTERED (invoice date if not registered yet).
  const saleDate = (s: (typeof all)[number]) => s.reg_date ?? s.invoice_date ?? ''
  const ytd = all.filter(s => saleDate(s).startsWith(year)).length
  const mtd = all.filter(s => saleDate(s).startsWith(thisMonth)).length
  const financed = all.filter(s => s.financed).length
  const awaiting = all.filter(s => s.disbursement === 'awaiting' || s.disbursement === 'submitted').length

  const months = [...new Set(all.map(s => saleDate(s).slice(0, 7)).filter(Boolean))].sort().reverse()
  const filtered = filterSales(all, { q, month }).map(s => ({ ...s, group: groupOf(groupMap, s.model_code) }))
  const modelCounts = emptyCounts()
  for (const s of filtered) modelCounts[s.group]++
  const rows = model ? filtered.filter(s => s.group === model) : filtered
  const shown = rows.slice(0, MAX_ROWS)
  const canUpload = can.uploadProof(user.role)

  return (
    <>
      <h1 className="ph">Sales 🚗</h1>
      <p className="cap">Cars invoiced, who bought them, and whether the bank money has landed.</p>

      {unlinked ? (
        <div className="banner info">
          Your account isn’t linked to an advisor name yet — ask the Owner/Manager (Team &amp; Access).
        </div>
      ) : null}

      {situation ? <SalesSituation s={situation} shortName={n => (n ? adv.short(n) : '—')} /> : null}

      <div className="grid">
        <Stat label={`Cars invoiced ${year}`} value={ytd} />
        <Stat label="This month" value={mtd} />
        <Stat label="Financed / Cash" value={`${financed} / ${all.length - financed}`} />
        <Stat label="Awaiting bank disbursement" value={awaiting} yes={awaiting > 0} />
      </div>

      {can.verifyPayment(user.role) ? (
        <section className="abox red">
          <div className="abox-h">
            <h2>Payment proofs to check</h2>
            <span className="abox-count">{pending.length}</span>
          </div>
          <div className="abox-b flush">
            {pending.length === 0 ? (
              <p className="dt-none">All caught up — no proofs waiting. 🎉</p>
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Payment for</th>
                    <th>Amount</th>
                    <th>Received</th>
                    <th>Car</th>
                    <th>Uploaded by</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map(p => (
                    <tr key={p.id}>
                      <td data-label="File">
                        <a href={`/proofs/view/${p.id}`} target="_blank" rel="noopener noreferrer">
                          {p.file_mime === 'application/pdf' ? '📄' : '🖼️'} View
                        </a>
                      </td>
                      <td data-label="Payment for">{PROOF_LABEL[p.kind] ?? p.kind}</td>
                      <td data-label="Amount">{rmFmt(p.amount)}</td>
                      <td data-label="Received">{fmtDate(p.received_date)}</td>
                      <td data-label="Car">
                        {p.car}
                        {p.customer_name ? <span className="dt-sub">{p.customer_name}</span> : null}
                      </td>
                      <td data-label="Uploaded by">
                        {p.uploaded_by_name ?? '—'}
                        {p.note ? <span className="dt-sub">“{p.note}”</span> : null}
                      </td>
                      <td data-label="Decision"><ProofReview id={p.id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      ) : null}

      <ModelPills path="/sales" counts={modelCounts} active={model} params={{ q, month }} />

      <form className="dt-filter" method="get" role="search">
        {model ? <input type="hidden" name="model" value={model} /> : null}
        <label htmlFor="sales-q" className="sr">Search sales</label>
        <input id="sales-q" name="q" type="search" defaultValue={q} placeholder="Model, customer, reg, chassis, advisor…" />
        <label htmlFor="sales-month" className="sr">Invoice month</label>
        <select id="sales-month" name="month" defaultValue={month}>
          <option value="">All months</option>
          {months.map(m => <option key={m} value={m}>{fmtMonth(m)}</option>)}
        </select>
        <button type="submit" className="btn">Filter</button>
        {q || month || model ? <Link href="/sales" className="btn ghost">Clear</Link> : null}
      </form>

      {all.length === 0 ? (
        <div className="empty">
          {unlinked
            ? 'Once your account is linked to your advisor name, your sales will show here.'
            : 'No sales yet — they’ll appear here after the first sync from Drive.'}
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">No sales match that filter. <Link href="/sales">Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">
            {rows.length === all.length ? `${rows.length} sales` : `${rows.length} of ${all.length} sales`}
            {rows.length > MAX_ROWS ? ` — showing the newest ${MAX_ROWS}; use the filter to narrow down` : ''}
          </p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Invoice date</th>
                <th>Invoice no</th>
                <th>Model</th>
                <th>Colour</th>
                <th>Reg no</th>
                <th>Customer</th>
                <th>Advisor</th>
                <th>Bank</th>
                <th>Disbursement</th>
                <th>Proofs</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.chassis_no}>
                  <td data-label="Invoice date">{fmtDate(s.invoice_date)}</td>
                  <td data-label="Invoice no">{s.invoice_no ?? '—'}</td>
                  <td data-label="Model">
                    <b>{s.group}</b> {s.model_code ?? '—'}
                    <span className="dt-sub">{s.chassis_no}</span>
                  </td>
                  <td data-label="Colour">{s.colour ?? '—'}</td>
                  <td data-label="Reg no">{s.reg_no ?? '—'}</td>
                  <td data-label="Customer">{s.customer_name ?? '—'}</td>
                  <td data-label="Advisor">{adv.short(s.advisor_name, s.advisor_code)}</td>
                  <td data-label="Bank">{s.financed ? s.bank_code ?? 'Loan' : 'Cash'}</td>
                  <td data-label="Disbursement">
                    <span className={`pill ${PILL[s.disbursement]}`}>{DISBURSEMENT_LABEL[s.disbursement]}</span>
                  </td>
                  <td data-label="Proofs">
                    <div className="dt-proofs">
                      <ProofLinks proofs={s.proofs} />
                      {canUpload ? (
                        <ProofUpload
                          chassisNo={s.chassis_no}
                          rcoNo={s.rco_no}
                          defaultKind={s.financed ? 'bank_disbursement' : 'insurance_1st'}
                          carLabel={[s.model_code, s.reg_no ?? s.chassis_no, s.customer_name].filter(Boolean).join(' · ')}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}
