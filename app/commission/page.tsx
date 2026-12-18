// 💰 Commission — "roughly how much an advisor earns if their cars register this month"
// (owner, 16 Dec 2026). Advisors see their own; Owner / Manager / Executive see everyone.
// Rates / tiers / rules: Targets & Commitments › Comm Rates · Comm Tiers · Comm Rules (read on sync).
// Memos: uploaded here by Owner / Manager (incentive or deduction per car for a period).
// Per car the SA keys in: discount given, rough insurance commission, accessories sold.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { getAdvisors } from '@/lib/advisors'
import { getCommission, type CommCar } from '@/lib/commission'
import { MODEL_GROUPS } from '@/lib/model-defs'
import { dmy } from '@/lib/fmt-date'
import MemoUpload from '@/app/_components/MemoUpload'
import CommInputCell from '@/app/_components/CommInputCell'
import { deleteMemo } from './actions'
import { MEMOS } from '@/lib/hiewa-memos'

export const dynamic = 'force-dynamic'

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const rm = (n: number | null | undefined) => (n == null ? '—' : 'RM ' + Math.round(n).toLocaleString('en-MY'))
const signed = (n: number) => (n < 0 ? `− RM ${Math.abs(Math.round(n)).toLocaleString('en-MY')}` : `RM ${Math.round(n).toLocaleString('en-MY')}`)

export default async function Commission({ searchParams }: { searchParams: Promise<{ sa?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const adv = await getAdvisors()
  const isAdvisor = user.role === 'advisor'
  const me = isAdvisor ? adv.short(user.advisor_name) : null
  const data = await getCommission(me)
  const canMemo = user.role === 'owner' || user.role === 'manager'
  const [y, m] = data.month.split('-').map(Number)
  const monthLabel = `${MONTH[m - 1]} ${y}`

  const totals = data.sas.reduce((t, s) => ({ reg: t.reg + s.registered, pos: t.pos + s.possible, certain: t.certain + s.certainRm, possible: t.possible + s.possibleRm, tss: t.tss + s.tss, tssRm: s.tssRm == null ? t.tssRm : (t.tssRm ?? 0) + s.tssRm }), { reg: 0, pos: 0, certain: 0, possible: 0, tss: 0, tssRm: null as number | null })
  const pick = isAdvisor ? data.sas[0] ?? null : data.sas.find(s => s.sa === sp.sa) ?? null
  const canEditCar = (c: CommCar) => user.role === 'owner' || user.role === 'manager' || (isAdvisor && c.sa === me)
  const notKeyed = (pick?.cars ?? []).filter(c => c.input.ins_comm == null && c.input.discount == null).length
  // Hiewa memos for this month (lib/hiewa-memos.ts) — applied per car on the Commission tab.
  const monthMemos = MEMOS.filter(mm => mm.regFrom.slice(0, 7) === data.month)
  const yn = (b: boolean) => (b ? 'Yes' : <span className="neg">No</span>)
  const applyOptions = [{ value: 'ALL', label: 'All models' }, ...MODEL_GROUPS.map(g => ({ value: g.toUpperCase(), label: g }))]

  return (
    <>
      <h1 className="ph">Commission 💰</h1>
      <p className="cap">{isAdvisor ? 'Roughly what you’ll earn' : 'Roughly what each advisor earns'} if the cars register this month — <b>{monthLabel}</b>. An estimate, not a payslip.</p>

      {data.configMissing ? (
        <div className="banner warn">
          Commission rates aren’t filled in yet — fill <b>Targets &amp; Commitments › Comm Rates</b> (Base RM per model code), <b>Comm Tiers</b> and <b>Comm Rules</b>, then sync. Until then the base shows RM 0.
        </div>
      ) : null}

      {(() => {
        const r = data.config?.rules ?? {}
        const miss = [['hp comm', 'HP comm'], ['insurance comm', 'Insurance comm']].filter(([k]) => r[k] == null).map(([, l]) => l)
        return miss.length ? (
          <div className="banner warn">
            Hiewa memo comm is on. Add {miss.map((l, i) => <span key={l}>{i ? ' and ' : ''}<b>{l}</b></span>)} (RM per car) as rows in <b>Targets &amp; Commitments › Comm Rules</b>, and the <b>Base</b> for “Full Comm” models (Vios G, Fortuner) in <b>Comm Rates</b>, then sync.
          </div>
        ) : null
      })()}

      <div className="tss-page">
        <div className="tss-kpis order-kpis">
          <div className="tk">
            <p className="tk-l">Registered — certain</p>
            <p className="tk-v">{rm(isAdvisor ? pick?.certainRm ?? 0 : totals.certain)}</p>
            <p className="tk-s">{isAdvisor ? pick?.registered ?? 0 : totals.reg} car{(isAdvisor ? pick?.registered ?? 0 : totals.reg) === 1 ? '' : 's'} registered in {MONTH[m - 1]}</p>
          </div>
          <div className="tk">
            <p className="tk-l">On the way — possible</p>
            <p className="tk-v">+ {rm(isAdvisor ? pick?.possibleRm ?? 0 : totals.possible)}</p>
            <p className="tk-s">{isAdvisor ? pick?.possible ?? 0 : totals.pos} order{(isAdvisor ? pick?.possible ?? 0 : totals.pos) === 1 ? '' : 's'} with a car linked, if they register this month</p>
          </div>
          <div className="tk">
            <p className="tk-l">If all register</p>
            <p className="tk-v">{rm(isAdvisor ? (pick?.certainRm ?? 0) + (pick?.possibleRm ?? 0) : totals.certain + totals.possible)}</p>
            <p className="tk-s">certain + possible (incentive steps counted at the bigger number of cars)</p>
          </div>
          <div className="tk">
            <p className="tk-l">TSS — paid separately</p>
            <p className="tk-v">{isAdvisor ? pick?.tss ?? 0 : totals.tss}<small> packages</small></p>
            <p className="tk-s">{(isAdvisor ? pick?.tssRm : totals.tssRm) == null ? 'A package isn’t in the TSS price list — set Comm Rules › TSS package' : `≈ ${rm(isAdvisor ? pick?.tssRm : totals.tssRm)} · per package from Toyota’s TSS price list (1 Nov 2026)`}</p>
          </div>
          <div className={`tk${notKeyed ? ' tk-below' : ''}`}>
            <p className="tk-l">Memos in force</p>
            <p className="tk-v">{monthMemos.length + data.memos.filter(mm => mm.valid_from <= new Date().toISOString().slice(0, 10) && (!mm.valid_to || mm.valid_to >= new Date().toISOString().slice(0, 10))).length}</p>
            <p className="tk-s">{monthMemos.map(mm => mm.ref).join(' · ') || 'Hiewa memos — list below'}{pick && notKeyed ? <><br /><span className="neg">{notKeyed} car{notKeyed === 1 ? '' : 's'} without discount / insurance keyed in</span></> : null}</p>
          </div>
        </div>

        {!isAdvisor ? (
          <>
            <p className="rowlabel">Commission by SA · click a name to see each car</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">BY SA</span></div>
                <span className="lb-title">Estimate · {monthLabel}</span>
              </header>
              {data.sas.length === 0 ? <p className="lb-note">No cars registered or on the way this month yet.</p> : (
                <table className="tbl age-grid">
                  <thead><tr><th>SA</th><th>Registered</th><th>On the way</th><th className="grp-split">Certain</th><th>Possible</th><th>If all register</th><th className="grp-split">TSS (separate)</th></tr></thead>
                  <tbody>
                    {data.sas.map(s => (
                      <tr key={s.sa} className={pick?.sa === s.sa ? 'lb-mine' : ''}>
                        <td><Link href={pick?.sa === s.sa ? '/commission' : `/commission?sa=${encodeURIComponent(s.sa)}`} className="mb-link"><b>{s.sa}</b></Link></td>
                        <td>{s.registered}</td>
                        <td>{s.possible}</td>
                        <td className="grp-split"><b>{rm(s.certainRm)}</b></td>
                        <td>+ {rm(s.possibleRm)}</td>
                        <td><b>{rm(s.certainRm + s.possibleRm)}</b></td>
                        <td className="grp-split">{s.tss}{s.tssRm != null ? <span className="dt-sub">≈ {rm(s.tssRm)}</span> : null}</td>
                      </tr>
                    ))}
                    <tr className="age-total">
                      <td><b>Total</b></td><td><b>{totals.reg}</b></td><td><b>{totals.pos}</b></td>
                      <td className="grp-split"><b>{rm(totals.certain)}</b></td><td><b>+ {rm(totals.possible)}</b></td><td><b>{rm(totals.certain + totals.possible)}</b></td>
                      <td className="grp-split"><b>{totals.tss}</b></td>
                    </tr>
                  </tbody>
                </table>
              )}
            </section>
          </>
        ) : null}

        {pick ? (
          <>
            <p className="rowlabel">{isAdvisor ? 'Your cars' : `${pick.sa}’s cars`} · key in the discount and insurance commission for each car</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">BY CAR</span></div>
                <span className="lb-title">{pick.sa} · {pick.registered} registered + {pick.possible} on the way</span>
              </header>
              <table className="tbl age-grid comm-tbl">
                <thead><tr><th>Car</th><th>Loan / cash</th><th>Discount · insurance · accessories</th><th className="grp-split">Breakdown</th><th>Commission</th></tr></thead>
                <tbody>
                  {pick.cars.map(c => (
                    <tr key={c.key} className={c.status === 'possible' ? 'comm-possible' : ''}>
                      <td>
                        <span className={`pill ${c.status === 'registered' ? 'paid' : 'pending'}`}>{c.status === 'registered' ? `Registered ${dmy(c.date)}` : 'On the way'}</span>
                        {c.status === 'possible' ? (
                          <span className={`dt-sub${!c.tgt_reg || c.tgt_reg.slice(0, 7) !== data.month ? ' neg' : ' pct-ok'}`}>
                            {c.tgt_reg ? `Target reg ${dmy(c.tgt_reg)}${c.tgt_reg.slice(0, 7) !== data.month ? ' — not this month' : ''}` : 'No target reg date — key it in on Sales'}
                          </span>
                        ) : null}
                        <b className="comm-car">{c.group}</b><span className="dt-sub">{c.model_code ?? '—'} · {c.customer ?? '—'}</span>
                        <span className="dt-sub">{c.rco_no ?? ''}{c.chassis ? ` · ${c.chassis}` : ''}</span>
                      </td>
                      <td>{c.cash == null ? <span className="muted">not set</span> : c.cash ? 'Cash' : 'Loan'}</td>
                      <td><CommInputCell carKey={c.key} discount={c.input.discount} insComm={c.input.ins_comm} accessories={c.input.accessories} editable={canEditCar(c)} /></td>
                      <td className="grp-split comm-lines">
                        {c.lines.map((l, i) => <span key={i} className={l.rm < 0 ? 'neg' : ''}>{l.label}: {signed(l.rm)}</span>)}
                        {c.missingRate ? <span className="warn-txt">Base rate not set for this model code</span> : null}
                      </td>
                      <td><b>{rm(c.total)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="lb-note model-note">{monthMemos.length
                ? 'Per car (Hiewa memo): net comm for the model (or full comm) + HP comm + insurance comm (where the memo says Yes) − RM600 no loan − RM150 no insurance + model incentive at the SA’s unit step + volume incentive for that unit + 40% extra for an order taken before this month at a lower discount. A car never goes below RM 0.'
                : 'Per car: base + accessories (if ticked) + tier bonus + memo incentives − memo deductions + insurance commission − cash buyer − no Hiewa insurance (when insurance commission is 0 / blank) − over-discount ((discount − max discount) × deduct %). A car never goes below RM 0.'} Cars “on the way” count only if they register this month.</p>
            </section>
          </>
        ) : !isAdvisor && data.sas.length ? (
          <p className="cap">Click an SA above to see each car and the breakdown.</p>
        ) : null}

        {monthMemos.length ? (
          <>
            <p className="rowlabel">Hiewa memos for {monthLabel} · built into KKH OS · a memo applies to orders taken from its date that register by its deadline</p>
            {monthMemos.map(mm => (
              <section key={mm.ref} className="lb-card model-card">
                <header className="lb-head">
                  <div className="lb-tabs"><span className="on lb-tab-static">{mm.ref}</span></div>
                  <span className="lb-title">{mm.title} · orders from {dmy(mm.orderFrom)} · register by {dmy(mm.regTo)}</span>
                </header>
                <table className="tbl age-grid">
                  <thead><tr><th>Model</th><th>Compulsory discount</th><th>Net comm</th><th>HP comm</th><th>Insurance comm</th><th>Incentive</th><th>Volume incentive</th></tr></thead>
                  <tbody>
                    {mm.rows.map(r => (
                      <tr key={r.key}><td><b>{r.label}</b></td><td>{rm(r.discount)}</td><td>{r.netComm === 'full' ? 'Full comm' : rm(r.netComm)}</td><td>{yn(r.hp)}</td><td>{yn(r.ins)}</td><td>{yn(r.incentive)}</td><td>{yn(r.volume)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p className="lb-note">No loan −{rm(mm.noLoan)} · no insurance −{rm(mm.noIns)}{mm.specialNotePct ? ` · order taken before this month with a lower discount: ${mm.specialNotePct}% of the difference as extra incentive` : ''}</p>
                {mm.modelIncentive ? (
                  <table className="tbl age-grid">
                    <thead><tr><th>Model incentive (M1) — all the SA’s units</th>{mm.modelIncentive.steps.map(st => <th key={st}>{st} units</th>)}</tr></thead>
                    <tbody>{mm.modelIncentive.rates.map(r => <tr key={r.key}><td>{r.label}</td>{r.rm.map((v, i) => <td key={i}>{rm(v)}</td>)}</tr>)}</tbody>
                  </table>
                ) : null}
                {mm.volume ? <p className="lb-note">Volume incentive (M1), per unit: {mm.volume.map((v, i) => `units ${v.from}${mm.volume![i + 1] ? `–${mm.volume![i + 1].from - 1}` : '+'} ${rm(v.rm)}`).join(' · ')} (units 1–{mm.volume[0].from - 1} nothing)</p> : null}
              </section>
            ))}
          </>
        ) : null}

        <p className="rowlabel">Hiewa memos · incentives and deductions</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">MEMOS</span></div>
            <span className="lb-title">Applied automatically to cars registered in each memo’s period</span>
          </header>
          {data.memos.length === 0 ? <p className="lb-note">No memos uploaded yet.</p> : (
            <table className="tbl age-grid">
              <thead><tr><th>Memo</th><th>Valid</th><th>Applies to</th><th>Per car</th><th>File</th><th /></tr></thead>
              <tbody>
                {[...data.memos].sort((a, b) => b.valid_from.localeCompare(a.valid_from)).map(mm => (
                  <tr key={mm.id}>
                    <td><b>{mm.title}</b><span className="dt-sub">{mm.memo_no || 'no memo no.'}{mm.note ? ` · ${mm.note}` : ''}</span></td>
                    <td>{dmy(mm.valid_from)} – {mm.valid_to ? dmy(mm.valid_to) : 'until further notice'}</td>
                    <td>{mm.applies === 'ALL' ? 'All models' : mm.applies}</td>
                    <td className={mm.kind === 'deduction' ? 'neg' : 'pct-ok'}><b>{mm.kind === 'deduction' ? '−' : '+'} {rm(mm.rm)}</b></td>
                    <td><a href={`/commission/memo/${mm.id}`} target="_blank" rel="noopener noreferrer">📄 {mm.file_name ?? 'Open'}</a></td>
                    <td>{canMemo ? <form action={deleteMemo}><input type="hidden" name="id" value={mm.id} /><button className="btn ghost sm" type="submit">Delete</button></form> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {canMemo ? <MemoUpload applyOptions={applyOptions} /> : null}
    </>
  )
}
