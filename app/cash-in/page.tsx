// 🏦 Disbursement — getting the bank's loan money in after registration & delivery (owner, 16 Dec 2026).
// Steps per financed car: Registered (Vehicle Sales) → Delivered → Documents submitted to the bank →
// Disbursed (the SA uploads the bank proof; Owner / Manager / Admin verify it, which marks it received).
// Docs are late 3 days after delivery; a bank is overdue 7 days after submission.
// Bank rows come from the sync (records 'cash_in', kind 'bank_disbursement'; waiting until verified).
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getRecords, rm, type Rec } from '@/lib/records'
import { getAdvisors } from '@/lib/advisors'
import { supabase } from '@/lib/supabase'
import { getPendingProofs, fmtDate } from '@/lib/dealer/data'
import { PROOF_LABEL } from '@/lib/dealer/types'
import { dmy } from '@/lib/fmt-date'
import { BANK_OVERDUE_DAYS, DOCS, DOCS_LATE_DAYS, daysBetween, timerDays, type DisbStep } from '@/lib/disbursement'
import NoTimerToggle from '@/app/_components/NoTimerToggle'
import TelegramLink from '@/app/_components/TelegramLink'
import ProofReview, { ProofLinks } from '@/app/_components/ProofReview'
import ProofUpload from '@/app/_components/ProofUpload'
import DisbSteps from '@/app/_components/DisbSteps'

export const dynamic = 'force-dynamic'

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export default async function Disbursement({ searchParams }: { searchParams: Promise<{ month?: string; bank?: string; f?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'admin', 'advisor'])
  const sp = await searchParams
  const isAdvisor = user.role === 'advisor'
  const canCheck = can.verifyPayment(user.role)
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const thisMonth = today.slice(0, 7)
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : thisMonth
  const [y, mo] = month.split('-').map(Number)

  const [records, adv, pending] = await Promise.all([getRecords(), getAdvisors(), getPendingProofs(user)])
  const me = isAdvisor ? adv.short(user.advisor_name) : ''
  const bankRows = records.filter(r => r.category === 'cash_in' && r.meta?.kind === 'bank_disbursement')
    .filter(r => !isAdvisor || adv.short(r.meta?.advisor) === me)
  const waiting = bankRows.filter(r => (r.status || '').toLowerCase() === 'waiting')
  const steps = new Map<string, DisbStep>(records.filter(r => r.category === 'disb').map(r => [String(r.meta?.chassis), { delivered_on: r.meta?.delivered_on ?? null, submitted_on: r.meta?.submitted_on ?? null, docs: r.meta?.docs ?? {}, no_timer: r.meta?.no_timer ?? null }]))

  // Sales details (reg date, RCO for the LoU) and proofs for the cars still owed.
  const chassis = waiting.map(r => String(r.meta?.chassis))
  const saleBy = new Map<string, any>()
  const proofsBy = new Map<string, any[]>()
  for (let i = 0; i < chassis.length; i += 200) {
    const part = chassis.slice(i, i + 200)
    const [{ data: s }, { data: p }] = await Promise.all([
      supabase.from('dealer_sales').select('chassis_no,reg_date,reg_no,rco_no,invoice_date').in('chassis_no', part),
      supabase.from('payment_proofs').select('id,kind,status,chassis_no,received_date,amount,reject_reason').in('chassis_no', part),
    ])
    for (const x of s ?? []) saleBy.set(x.chassis_no, x)
    for (const x of p ?? []) proofsBy.set(x.chassis_no, [...(proofsBy.get(x.chassis_no) ?? []), x])
  }
  const rcos = [...saleBy.values()].map(s => s.rco_no).filter(Boolean)
  const louBy = new Map<string, any>()
  for (let i = 0; i < rcos.length; i += 200) {
    const { data } = await supabase.from('order_lou').select('id,rco_no,finance,file_name').in('rco_no', rcos.slice(i, i + 200)).order('created_at')
    for (const l of data ?? []) louBy.set(l.rco_no, l)
  }

  type Row = { r: Rec; chassis: string; bank: string; sale: any; step: DisbStep; stage: 'registered' | 'delivered' | 'submitted' | 'proof'; late: boolean; overdue: boolean; waitDays: number | null }
  const rows: Row[] = waiting.map(r => {
    const ch = String(r.meta?.chassis)
    const step = steps.get(ch) ?? { delivered_on: null, submitted_on: null, docs: {} }
    const hasProof = (proofsBy.get(ch) ?? []).some(p => p.kind === 'bank_disbursement' && p.status === 'submitted')
    const stage: Row['stage'] = hasProof ? 'proof' : step.submitted_on ? 'submitted' : step.delivered_on ? 'delivered' : 'registered'
    const timed = !step.no_timer
    const late = timed && !step.submitted_on && !!step.delivered_on && daysBetween(step.delivered_on, today) > DOCS_LATE_DAYS
    const overdue = timed && !!step.submitted_on && stage !== 'proof' && daysBetween(step.submitted_on, today) > BANK_OVERDUE_DAYS
    const sale = saleBy.get(ch) ?? {}
    const since = step.submitted_on ?? step.delivered_on ?? sale.reg_date ?? null
    return { r, chassis: ch, bank: String(r.meta?.bank ?? '—'), sale, step, stage, late, overdue, waitDays: since ? daysBetween(since, today) : null }
  })
  const sum = (xs: Row[]) => xs.reduce((n, x) => n + Number(x.r.amount || 0), 0)
  const notSubmitted = rows.filter(x => x.stage === 'registered' || x.stage === 'delivered')
  const submitted = rows.filter(x => x.stage === 'submitted' || x.stage === 'proof')
  const overdue = rows.filter(x => x.overdue)
  const received = bankRows.filter(r => (r.status || '').toLowerCase() !== 'waiting' && r.meta?.verified_proof_id)
  const receivedIn = (ym: string) => received.filter(r => String(r.meta?.received_date ?? '').startsWith(ym))
  const recMonth = receivedIn(month)

  // Average days from submission to the bank's money (cars with both dates).
  const daysToPay = (bank: string | null) => {
    const xs = received.filter(r => !bank || String(r.meta?.bank) === bank).map(r => {
      const st = steps.get(String(r.meta?.chassis))
      return st?.submitted_on && r.meta?.received_date ? daysBetween(st.submitted_on, String(r.meta.received_date)) : null
    }).filter((d): d is number => d != null && d >= 0)
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
  }
  const banks = [...new Set(rows.map(x => x.bank))].map(b => {
    const xs = rows.filter(x => x.bank === b)
    return { bank: b, n: xs.length, rm: sum(xs), overdue: xs.filter(x => x.overdue).length, oldest: Math.max(...xs.map(x => x.waitDays ?? 0)), avg: daysToPay(b) }
  }).sort((a, b) => b.rm - a.rm)

  const QUICK: Array<[string, string, (x: Row) => boolean]> = [
    ['notdelivered', 'Not delivered yet', x => x.stage === 'registered'],
    ['late', `Docs late (> ${DOCS_LATE_DAYS} days after delivery)`, x => x.late],
    ['overdue', `Bank overdue (> ${BANK_OVERDUE_DAYS} days)`, x => x.overdue],
    ['proof', 'Proof to check', x => x.stage === 'proof'],
  ]
  const quick = QUICK.find(([k]) => k === sp.f)
  const bankF = sp.bank && banks.some(b => b.bank === sp.bank) ? sp.bank : null
  const listed = rows.filter(x => (!bankF || x.bank === bankF) && (!quick || quick[2](x)))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.late) - Number(a.late) || (b.waitDays ?? 0) - (a.waitDays ?? 0))
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams()
    if (sp.month) p.set('month', sp.month)
    if (bankF) p.set('bank', bankF)
    if (quick) p.set('f', quick[0])
    for (const [k, v] of Object.entries(extra)) { if (v == null) p.delete(k); else p.set(k, v) }
    const t = p.toString()
    return t ? `/cash-in?${t}` : '/cash-in'
  }
  const money = (n: number) => (isAdvisor ? '' : rm(n))
  const stageLabel: Record<Row['stage'], string> = { registered: 'Registered — not delivered', delivered: 'Delivered — docs to submit', submitted: 'Submitted — waiting for bank', proof: 'Disbursement slip uploaded — Admin to check' }

  return (
    <>
      <h1 className="ph">Disbursement 🏦</h1>
      <p className="cap">{isAdvisor ? 'Your financed cars' : 'Financed cars'}: <b>Registered → Delivered → Documents to the bank → Disbursed</b>. Docs are due {DOCS_LATE_DAYS} days after delivery; a bank is overdue {BANK_OVERDUE_DAYS} days after submission.</p>

      <div className="tss-page">
        <div className="tss-kpis order-kpis">
          <div className="tk">
            <p className="tk-l">Waiting on banks</p>
            <p className="tk-v">{isAdvisor ? rows.length : rm(sum(rows))}{isAdvisor ? <small> cars</small> : null}</p>
            <p className="tk-s">{rows.length} financed car{rows.length === 1 ? '' : 's'} not disbursed yet</p>
          </div>
          <Link href={qs({ f: 'late' })} className={`tk tk-link${notSubmitted.some(x => x.late) ? ' tk-below' : ''}`}>
            <p className="tk-l">Docs not submitted yet</p>
            <p className="tk-v">{notSubmitted.length}<small> cars{isAdvisor ? '' : ` · ${rm(sum(notSubmitted))}`}</small></p>
            <p className="tk-s">{rows.filter(x => x.stage === 'registered').length} not delivered yet · <span className={notSubmitted.some(x => x.late) ? 'neg' : ''}>{notSubmitted.filter(x => x.late).length} late</span></p>
          </Link>
          <div className="tk">
            <p className="tk-l">Submitted, waiting for bank</p>
            <p className="tk-v">{submitted.length}<small> cars{isAdvisor ? '' : ` · ${rm(sum(submitted))}`}</small></p>
            <p className="tk-s">{daysToPay(null) != null ? `banks pay in ${daysToPay(null)} days on average` : 'average days shows once cars are paid'}{submitted.filter(x => x.stage === 'proof').length ? ` · ${submitted.filter(x => x.stage === 'proof').length} proof to check` : ''}</p>
          </div>
          <Link href={qs({ f: 'overdue' })} className={`tk tk-link${overdue.length ? ' tk-below' : ''}`}>
            <p className="tk-l">Bank overdue</p>
            <p className="tk-v">{overdue.length}<small> cars{isAdvisor ? '' : ` · ${rm(sum(overdue))}`}</small></p>
            <p className="tk-s">submitted more than {BANK_OVERDUE_DAYS} days ago, no money yet</p>
          </Link>
          <div className="tk">
            <p className="tk-l">Received — {MONTH[mo - 1].slice(0, 3)} {y}</p>
            <p className="tk-v">{isAdvisor ? recMonth.length : rm(recMonth.reduce((n, r) => n + Number(r.amount || 0), 0))}{isAdvisor ? <small> cars</small> : null}</p>
            <p className="tk-s">{recMonth.length} bank proof{recMonth.length === 1 ? '' : 's'} verified</p>
          </div>
        </div>

        {canCheck && pending.length ? (
          <>
            <p className="rowlabel">Payment proofs to check · {pending.length}</p>
            <section className="lb-card model-card sos-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static sos-pill">CHECK</span></div>
                <span className="lb-title">Verifying a bank proof marks that car disbursed</span>
              </header>
              <table className="tbl age-grid act-tbl">
                <thead><tr><th>File</th><th>Payment for</th><th>Amount</th><th>Received</th><th>Car</th><th>Uploaded by</th><th>Decision</th></tr></thead>
                <tbody>
                  {pending.map(p => (
                    <tr key={p.id}>
                      <td><a href={`/proofs/view/${p.id}`} target="_blank" rel="noopener noreferrer">{p.file_mime === 'application/pdf' ? '📄' : '🖼️'} View</a></td>
                      <td>{PROOF_LABEL[p.kind] ?? p.kind}</td>
                      <td>{rm(p.amount)}</td>
                      <td>{fmtDate(p.received_date)}</td>
                      <td>{p.car}{p.customer_name ? <span className="dt-sub">{p.customer_name}</span> : null}</td>
                      <td>{p.uploaded_by_name ?? '—'}{p.note ? <span className="dt-sub">“{p.note}”</span> : null}</td>
                      <td><ProofReview id={p.id} kind={p.kind} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        ) : null}

        {!isAdvisor && banks.length ? (
          <>
            <p className="rowlabel">By bank · who owes us and how fast they pay</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">BY BANK</span></div>
                <span className="lb-title">Waiting on banks · {rm(sum(rows))}</span>
              </header>
              <table className="tbl age-grid">
                <thead><tr><th>Bank</th><th>Cars</th><th>RM waiting</th><th>Overdue</th><th>Oldest</th><th>Avg days to pay</th></tr></thead>
                <tbody>
                  {banks.map(b => (
                    <tr key={b.bank}>
                      <td><Link href={qs({ bank: bankF === b.bank ? null : b.bank })} className="mb-link"><b>{b.bank}</b></Link></td>
                      <td>{b.n}</td><td><b>{rm(b.rm)}</b></td>
                      <td className={b.overdue ? 'neg' : ''}>{b.overdue || <span className="muted">—</span>}</td>
                      <td>{b.oldest} days</td>
                      <td>{b.avg == null ? <span className="muted">—</span> : `${b.avg} days`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        ) : null}
      </div>

      <p className="rowlabel" style={{ marginTop: 20 }}>{isAdvisor ? 'Your cars waiting on the bank' : 'Cars waiting on the bank'} · most overdue first ({listed.length})</p>
      <div className="quick-f" role="group" aria-label="Quick filters">
        <span className="cap">Show only:</span>
        {QUICK.map(([k, label, test]) => (
          <Link key={k} href={qs({ f: quick?.[0] === k ? null : k })} className={`qf${quick?.[0] === k ? ' on' : ''}`}>{label} <b>{rows.filter(test).length}</b></Link>
        ))}
        {bankF ? <Link href={qs({ bank: null })} className="qf on">{bankF} ×</Link> : null}
      </div>
      {listed.length === 0 ? <div className="empty">{rows.length ? 'No cars match this filter.' : 'Nothing waiting — every bank has paid. 🎉'}</div> : (
        <table className="tbl lead-tbl disb-tbl">
          <thead><tr><th>Car</th><th>Bank</th><th>Registered</th><th>Stage</th><th>Steps (SA)</th><th>Bank proof</th></tr></thead>
          <tbody>
            {listed.map(x => {
              const lou = x.sale.rco_no ? louBy.get(x.sale.rco_no) : null
              const own = !isAdvisor || adv.short(x.r.meta?.advisor) === me
              return (
                <tr key={x.chassis}>
                  <td>
                    <b>{x.r.meta?.customer ?? '—'}</b>
                    <span className="dt-sub">{adv.short(x.r.meta?.advisor)} · {x.r.meta?.model ?? '—'} · {x.sale.reg_no ?? x.chassis}</span>
                    {lou ? <a className="dt-sub" href={`/lou/view/${lou.id}`}>📄 {lou.file_name ?? `LoU ${lou.finance}`}</a> : <span className="dt-sub neg">No LoU attached</span>}
                  </td>
                  <td><b>{x.bank}</b>{!isAdvisor ? <span className="dt-sub">{money(Number(x.r.amount || 0))}</span> : null}</td>
                  <td>{x.sale.reg_date ? dmy(x.sale.reg_date) : <span className="muted">—</span>}<span className="dt-sub">invoiced {x.sale.invoice_date ? dmy(x.sale.invoice_date) : '—'}</span></td>
                  <td>
                    <span className={`pill ${x.stage === 'proof' ? 'paid' : x.overdue || x.late ? 'rejected' : 'pending'}`}>{stageLabel[x.stage]}</span>
                    {x.step.no_timer ? (
                      <span className="dt-sub">⏸ No timer — {x.step.no_timer.reason} ({x.step.no_timer.by})</span>
                    ) : timerDays(x.step, today) != null && x.stage !== 'proof' ? (
                      <span className={`dt-sub timer${x.overdue || x.late ? ' neg' : ''}`}>⏱ Day {timerDays(x.step, today)} since delivery — {x.stage === 'submitted' ? `chase ${x.bank} for the disbursement slip` : 'submit the documents'}{x.overdue ? ' (bank overdue)' : x.late ? ' (docs late)' : ''}</span>
                    ) : x.stage === 'registered' ? <span className="dt-sub">Timer starts when the delivery date is keyed in</span> : null}
                    {['owner', 'manager', 'executive'].includes(user.role) && x.stage !== 'proof' ? <NoTimerToggle chassis={x.chassis} off={!!x.step.no_timer} reason={x.step.no_timer?.reason ?? null} /> : null}
                  </td>
                  <td><DisbSteps chassis={x.chassis} delivered={x.step.delivered_on} submitted={x.step.submitted_on} docs={x.step.docs as Record<string, boolean>} docList={DOCS.map(d => ({ key: d.key, label: d.label }))} editable={own && user.role !== 'executive'} /></td>
                  <td>
                    <ProofLinks proofs={(proofsBy.get(x.chassis) ?? []) as any} />
                    {can.uploadProof(user.role) && own ? <ProofUpload chassisNo={x.chassis} rcoNo={x.sale.rco_no ?? null} defaultKind="bank_disbursement" carLabel={[x.r.meta?.model, x.sale.reg_no ?? x.chassis, x.r.meta?.customer].filter(Boolean).join(' · ')} /> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <div className="tss-page" style={{ marginTop: 24 }}>
        <p className="rowlabel">Received · bank money verified in {MONTH[mo - 1]} {y}</p>
        <nav className="stock-tabs" aria-label="Month">
          {[2, 1, 0].map(n => { const d = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1 - n, 1)).toISOString().slice(0, 7); return <Link key={d} href={qs({ month: d === thisMonth ? null : d })} className={d === month ? 'on' : ''}>{MONTH[Number(d.slice(5, 7)) - 1].slice(0, 3)} <span>{receivedIn(d).length}</span></Link> })}
        </nav>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">RECEIVED</span></div>
            <span className="lb-title">{recMonth.length} car{recMonth.length === 1 ? '' : 's'}{isAdvisor ? '' : ` · ${rm(recMonth.reduce((n, r) => n + Number(r.amount || 0), 0))}`}</span>
          </header>
          {recMonth.length === 0 ? <p className="lb-note">Nothing verified as received in {MONTH[mo - 1]} yet. Before 1 Dec 2026 bank money was assumed received.</p> : (
            <table className="tbl age-grid">
              <thead><tr><th>Car</th><th>Bank</th><th>Received</th><th>Receipt</th><th>Days from submission</th>{isAdvisor ? null : <th>Amount</th>}</tr></thead>
              <tbody>
                {recMonth.map(r => {
                  const st = steps.get(String(r.meta?.chassis))
                  return (
                    <tr key={r.id}>
                      <td><b>{r.meta?.customer ?? '—'}</b><span className="dt-sub">{adv.short(r.meta?.advisor)} · {r.meta?.model ?? '—'}</span></td>
                      <td>{r.meta?.bank ?? '—'}</td>
                      <td>{dmy(String(r.meta?.received_date).slice(0, 10))}</td>
                      <td>{r.meta?.receipt_no ?? <span className="muted">—</span>}{r.meta?.receipt_by ? <span className="dt-sub">by {r.meta.receipt_by}</span> : null}</td>
                      <td>{st?.submitted_on && r.meta?.received_date ? `${daysBetween(st.submitted_on, String(r.meta.received_date))} days` : <span className="muted">—</span>}</td>
                      {isAdvisor ? null : <td>{rm(r.amount)}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
      <TelegramLink current={records.find(r => (r as any).sync_key === `tg:${user.email.toLowerCase()}`)?.meta?.chat_id ?? null} botName="khookayhoon_jarvis_bot" />
    </>
  )
}
