// 👉 Insurance Renewal tab (Cars) — owner, 25 Dec 2026. Built from Toyota's insurance reports in the
// Drive folder (lib/dealer/insurance-parse.ts → insurance_policies; rules in lib/insurance.ts):
//   1st-year renewals — cars we sold (VD120R1), followed up by the SA who sold the car;
//   repeat renewals   — policies renewed through us before (VD130R1), followed up by last year's handler.
// End date = expiry = the month's target. Due 60 days before, red at 30. Renewed = marked here AND
// shown in Toyota's next renewal report. SAs see their own customers.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getInsurance, DUE_DAYS, URGENT_DAYS, type InsRow, type InsStatus } from '@/lib/insurance'
import { dmy } from '@/lib/fmt-date'
import InsFollowCell from '@/app/_components/InsFollowCell'

export const dynamic = 'force-dynamic'

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-MY', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : '—')
const STATUS: Record<InsStatus, { label: string; pill: string }> = {
  renewed: { label: 'Renewed ✓', pill: 'done' },
  toyota: { label: 'Toyota shows renewed — mark it', pill: 'waiting' },
  marked: { label: 'Marked — waiting for Toyota report', pill: 'waiting' },
  not_renewing: { label: 'Not renewing', pill: 'lost' },
  open: { label: 'Open', pill: 'open' },
}
const isOpen = (r: InsRow) => r.status === 'open'
const done = (r: InsRow) => r.status === 'renewed'

type Show = 'due' | 'urgent' | 'expired' | 'marked' | 'month' | 'not'

export default async function InsuranceRenewal({ searchParams }: { searchParams: Promise<{ m?: string; show?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const seeAll = can.seeAllDealerData(user.role)
  const { rows, today, missing, months } = await getInsurance(user)
  const thisMonth = today.slice(0, 7)

  if (missing) {
    return (
      <div className="tss-page">
        <h1 className="ph">Insurance Renewal 🛡️</h1>
        <div className="empty">Insurance Renewal isn’t set up yet — run <code>supabase/insurance.sql</code> once in Supabase › SQL Editor, then press ⟳ Update from Drive on the Dashboard.</div>
      </div>
    )
  }

  // Expiry months to pick from: from 2 months back, up to 12 months.
  const back2 = (() => { const d = new Date(`${thisMonth}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 2); return d.toISOString().slice(0, 7) })()
  const pills = months.filter(m => m >= back2).slice(0, 12)
  const month = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : pills.find(m => m >= thisMonth) ?? pills[0] ?? thisMonth
  const show: Show = (['due', 'urgent', 'expired', 'marked', 'month', 'not'] as const).find(s => s === sp.show) ?? 'due'

  const inMonth = rows.filter(r => r.month === month)
  const first = inMonth.filter(r => r.report === 'first')
  const repeat = inMonth.filter(r => r.report === 'renewal')
  const dueNow = rows.filter(r => isOpen(r) && r.days >= 0 && r.days <= DUE_DAYS)
  const urgent = dueNow.filter(r => r.days <= URGENT_DAYS)
  const expired = rows.filter(r => isOpen(r) && r.days < 0 && r.days >= -DUE_DAYS)
  const marked = rows.filter(r => r.status === 'marked' || r.status === 'toyota')
  const notRenewing = rows.filter(r => r.status === 'not_renewing' && r.days >= -DUE_DAYS)

  // By expiry month (next 12 months from the picker's start)
  const monthLines = pills.map(m => {
    const list = rows.filter(r => r.month === m)
    const f = list.filter(r => r.report === 'first'), s = list.filter(r => r.report === 'renewal')
    return { m, f: f.length, fDone: f.filter(done).length, s: s.length, sDone: s.filter(done).length, marked: list.filter(r => r.status === 'marked' || r.status === 'toyota').length, not: list.filter(r => r.status === 'not_renewing').length, open: list.filter(isOpen).length }
  })

  // By SA (selected month targets + what's due now)
  const bySa = new Map<string, { sa: string; f: number; fDone: number; s: number; sDone: number; due: number; urgent: number; expired: number }>()
  const sa = (n: string) => bySa.get(n) ?? bySa.set(n, { sa: n, f: 0, fDone: 0, s: 0, sDone: 0, due: 0, urgent: 0, expired: 0 }).get(n)!
  for (const r of inMonth) { const l = sa(r.sa); if (r.report === 'first') { l.f++; if (done(r)) l.fDone++ } else { l.s++; if (done(r)) l.sDone++ } }
  for (const r of dueNow) { const l = sa(r.sa); l.due++; if (r.days <= URGENT_DAYS) l.urgent++ }
  for (const r of expired) sa(r.sa).expired++
  const saLines = [...bySa.values()].sort((a, b) => (a.sa === 'Office' ? 1 : 0) - (b.sa === 'Office' ? 1 : 0) || b.urgent - a.urgent || b.due - a.due || b.f + b.s - (a.f + a.s))

  const lists: [Show, string, InsRow[]][] = [
    ['due', `Due now (≤ ${DUE_DAYS} days)`, dueNow],
    ['urgent', `Urgent (≤ ${URGENT_DAYS} days)`, urgent],
    ['expired', 'Expired, not renewed', expired],
    ['marked', 'Waiting for confirmation', marked],
    ['month', `All ${monthName(month)}`, inMonth],
    ['not', 'Not renewing', notRenewing],
  ]
  const listed = lists.find(([k]) => k === show)![2]
  const q = (o: { m?: string; show?: string }) => `/insurance-renewal?m=${o.m ?? month}&show=${o.show ?? show}`

  return (
    <div className="tss-page">
      <h1 className="ph">Insurance Renewal 🛡️</h1>
      <p className="cap">
        From Toyota’s insurance reports in the Drive folder. A policy’s end date is its expiry — the month it falls in is that month’s
        target. Follow up from {DUE_DAYS} days before; red at {URGENT_DAYS} days. A renewal counts when it is marked here <b>and</b> Toyota’s
        next renewal report shows it. {seeAll ? '1st year → the SA who sold the car · repeat → whoever renewed it last time.' : 'These are your customers.'}
      </p>

      {rows.length === 0 ? (
        <div className="empty">No insurance reports read yet. Put Toyota’s VD120R1 (New Insurance Retention) and VD130R1 (Insurance Renewal Retention) reports in the Drive folder, then press ⟳ Update from Drive on the Dashboard.</div>
      ) : (
        <>
          <div className="quick-f" role="group" aria-label="Expiry month">
            {pills.map(m => <Link key={m} href={q({ m, show: show === 'month' ? 'month' : show })} className={`qf${m === month ? ' on' : ''}`}>{monthName(m)}</Link>)}
          </div>

          {/* Five boxes (house style) */}
          <div className="tss-kpis order-kpis">
            <Link href={q({ show: 'month' })} className="tk tk-link">
              <p className="tk-l">1st-year renewals · {monthName(month)}</p>
              <p className="tk-v">{first.filter(done).length} / {first.length}<small> · {pct(first.filter(done).length, first.length)}</small></p>
              <p className="tk-s">cars we sold whose 1st-year cover ends this month{first.filter(r => r.status === 'marked' || r.status === 'toyota').length ? ` · ${first.filter(r => r.status === 'marked' || r.status === 'toyota').length} waiting confirmation` : ''}</p>
            </Link>
            <Link href={q({ show: 'month' })} className="tk tk-link">
              <p className="tk-l">Repeat renewals · {monthName(month)}</p>
              <p className="tk-v">{repeat.filter(done).length} / {repeat.length}<small> · {pct(repeat.filter(done).length, repeat.length)}</small></p>
              <p className="tk-s">renewed through us last year, due again this month{repeat.filter(r => r.status === 'marked' || r.status === 'toyota').length ? ` · ${repeat.filter(r => r.status === 'marked' || r.status === 'toyota').length} waiting confirmation` : ''}</p>
            </Link>
            <Link href={q({ show: 'due' })} className="tk tk-link">
              <p className="tk-l">Due now</p>
              <p className="tk-v">{dueNow.length}<small> policies</small></p>
              <p className="tk-s">expiring within {DUE_DAYS} days, not renewed yet</p>
            </Link>
            <Link href={q({ show: 'urgent' })} className={`tk tk-link${urgent.length || expired.length ? ' tk-below' : ''}`}>
              <p className="tk-l">Urgent · expired</p>
              <p className="tk-v">{urgent.length}<small> · {expired.length} expired</small></p>
              <p className="tk-s">{URGENT_DAYS} days or less left · expired in the last {DUE_DAYS} days with no renewal</p>
            </Link>
            <Link href={q({ show: 'marked' })} className="tk tk-link">
              <p className="tk-l">Waiting for confirmation</p>
              <p className="tk-v">{marked.length}</p>
              <p className="tk-s">{marked.filter(r => r.status === 'marked').length} marked here, not in Toyota’s report yet · {marked.filter(r => r.status === 'toyota').length} in Toyota’s report, not marked</p>
            </Link>
          </div>

          <p className="rowlabel">By expiry month — renewed / target</p>
          <section className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static">BY MONTH</span></div>
              <span className="lb-title">Renewed = marked here and in Toyota’s renewal report</span>
            </header>
            <table className="tbl age-grid">
              <thead><tr><th>Expiry month</th><th>1st year</th><th>Repeat</th><th>Total</th><th>Waiting confirmation</th><th>Not renewing</th><th>Open</th></tr></thead>
              <tbody>
                {monthLines.map(l => (
                  <tr key={l.m} className={l.m === month ? 'on' : ''}>
                    <td><Link href={q({ m: l.m, show: 'month' })}><b>{monthName(l.m)}</b></Link></td>
                    <td>{l.fDone} / {l.f}<span className="dt-sub">{pct(l.fDone, l.f)}</span></td>
                    <td>{l.sDone} / {l.s}<span className="dt-sub">{pct(l.sDone, l.s)}</span></td>
                    <td><b>{l.fDone + l.sDone} / {l.f + l.s}</b><span className="dt-sub">{pct(l.fDone + l.sDone, l.f + l.s)}</span></td>
                    <td>{l.marked || '—'}</td>
                    <td>{l.not || '—'}</td>
                    <td>{l.open}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="rowlabel">By SA — {monthName(month)} renewed / target · due now</p>
          <section className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static">{seeAll ? 'SA BOARD' : 'MINE'}</span></div>
              <span className="lb-title">SAs who have left → Office</span>
            </header>
            {saLines.length === 0 ? <p className="lb-note">Nothing due.</p> : (
              <table className="tbl age-grid">
                <thead><tr><th>SA</th><th>1st year</th><th>Repeat</th><th>Due now</th><th>Urgent</th><th>Expired</th></tr></thead>
                <tbody>
                  {saLines.map(l => (
                    <tr key={l.sa}>
                      <td><b>{l.sa}</b></td>
                      <td>{l.f ? `${l.fDone} / ${l.f}` : '—'}</td>
                      <td>{l.s ? `${l.sDone} / ${l.s}` : '—'}</td>
                      <td>{l.due || '—'}</td>
                      <td className={l.urgent ? 'neg' : ''}>{l.urgent ? <b>{l.urgent}</b> : '—'}</td>
                      <td className={l.expired ? 'neg' : ''}>{l.expired || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <p className="rowlabel" id="list">Follow-up list</p>
          <div className="quick-f" role="group" aria-label="Follow-up filter">
            {lists.map(([k, label, list]) => <Link key={k} href={`${q({ show: k })}#list`} className={`qf${k === show ? ' on' : ''}`}>{label}<b>{list.length}</b></Link>)}
          </div>
          {listed.length === 0 ? <div className="empty">Nothing here. 👍</div> : (
            <table className="tbl">
              <thead><tr><th>Customer</th><th>Car</th><th>Type</th>{seeAll ? <th>SA</th> : null}<th>Current cover</th><th>Expires</th><th>Days left</th><th>Status</th><th>Follow-up</th></tr></thead>
              <tbody>
                {listed.map(r => (
                  <tr key={r.key}>
                    <td data-label="Customer"><b>{r.customer ?? '—'}</b></td>
                    <td data-label="Car">{r.reg ?? '—'}{r.model || r.chassis ? <span className="dt-sub">{[r.model, r.report === 'first' ? r.chassis : null].filter(Boolean).join(' · ')}</span> : null}</td>
                    <td data-label="Type">{r.report === 'first' ? '1st year' : 'Repeat'}</td>
                    {seeAll ? <td data-label="SA">{r.sa}</td> : null}
                    <td data-label="Current cover">{r.insurer ?? '—'}<span className="dt-sub">{r.coverNote ?? ''}</span></td>
                    <td data-label="Expires">{dmy(r.end)}</td>
                    <td data-label="Days left" className={isOpen(r) && r.days <= URGENT_DAYS ? 'neg' : ''}>{r.days < 0 ? <b>expired {-r.days}d ago</b> : <b>{r.days}</b>}</td>
                    <td data-label="Status"><span className={`pill ${STATUS[r.status].pill}`}>{STATUS[r.status].label}</span>{r.renewedOn ? <span className="dt-sub">Toyota: new cover from {dmy(r.renewedOn)}</span> : null}</td>
                    <td data-label="Follow-up"><InsFollowCell k={r.key} follow={r.follow} insurer={r.insurer} canEdit /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}
