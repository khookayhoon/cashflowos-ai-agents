// 🧑‍💼 The Advisor's Dashboard (role = advisor, linked to an advisor name).
// Five blocks, top to bottom:
//   ① My scorecard — YTD row then MTD row: sales vs target (cars/month × months), TSS vs 15% of sales,
//      SSI Outlet / SSI SA / NPS, 1st & Sub Year renewals vs target, Toyota MyApps vs target (+ leads keyed in, MTD)
//   ② My car-sales pipeline (the same funnel management sees, limited to me)
//   ③ My to-do today — bookings with no Order Type / LoU / car, bank disbursements waiting on my proof
//   ④ My follow-ups — my leads + my items (tasks, TSS, SSI & NPS, insurance, activities) due today or overdue
//   ⑤ Sales-units leaderboard (YTD / MTD tabs) — sits between the YTD and MTD scorecard rows
// Everything is scoped to the advisor: getOrders / getSales already return only their rows.
import Link from 'next/link'
import type { SessionUser } from '@/lib/session-core'
import { getRecords, type Rec } from '@/lib/records'
import { activityChoices } from '@/lib/activities'
import { getAdvisors } from '@/lib/advisors'
import { getCarFunnel } from '@/lib/dealer/funnel'
import { getOrders, getSales, todayKL, fmtDate } from '@/lib/dealer/data'
import { saCommitments } from '@/lib/sa'
import { getLeadTargets, isMyLead, isOpenLead, createdMonthMY, LEAD_SOURCES } from '@/lib/leads'
import { MONTHS } from '@/lib/kpi-defs'
import { getSaKpi, rollup } from '@/lib/sa-kpi'
import { TSS_SHARE } from '@/lib/sa-kpi-defs'
import FunnelBar from './FunnelBar'
import Stat from './Stat'
import AddLeadForm from './AddLeadForm'
import SalesLeaderboard, { type BoardEntry } from './SalesLeaderboard'

// Categories (besides leads) that can carry meta.advisor and a due date.
const FOLLOW_CATS: Record<string, { label: string; href: string }> = {
  task: { label: 'Task', href: '/tasks' },
  tss: { label: 'TSS', href: '/tss' },
  ssi_nps: { label: 'SSI & NPS', href: '/ssi-nps' },
  insurance_renewal: { label: 'Insurance', href: '/insurance-renewal' },
  activity: { label: 'Activity', href: '/activities' },
}
const DONE = ['done', 'closed', 'completed', 'renewed', 'lost']

const of = (a: number, b: number | null | undefined) => `${a} / ${b ?? '—'}`
const r1 = (n: number) => Math.round(n * 10) / 10
const show = (n: number | null) => (n == null ? '—' : String(n))

// One scorecard row (YTD or MTD). `vs` cards turn amber when actual < target.
type Card = { label: string; actual: number | null; target?: number | null; vs: boolean; href?: string }
function ScoreRow({ title, cards }: { title: string; cards: Card[] }) {
  return (
    <>
      <p className="rowlabel">{title}</p>
      <div className="grid">
        {cards.map(c => (
          <Stat
            key={c.label}
            label={c.label}
            value={c.vs ? `${show(c.actual)} / ${show(c.target ?? null)}` : show(c.actual)}
            yes={c.vs && c.actual != null && c.target != null && c.actual < c.target}
            href={c.href}
          />
        ))}
      </div>
    </>
  )
}

// previewOf: set when an Owner / Manager is viewing as this advisor (read-only — no Add-a-lead form).
export default async function AdvisorDashboard({ user, previewOf }: { user: SessionUser; previewOf?: string }) {
  const today = todayKL()
  const [year, month] = today.split('-').map(Number)
  const ym = today.slice(0, 7)
  const adv = await getAdvisors()
  const me = adv.short(user.advisor_name)

  const [funnel, sa, orders, sales, records, leadTargets, kpi] = await Promise.all([
    getCarFunnel(user.advisor_name),
    saCommitments(null).catch(() => null),
    getOrders(user).catch(() => []),
    getSales(user).catch(() => []),
    getRecords(),
    getLeadTargets(year, month),
    getSaKpi(year, me),
  ])

  // ① scorecard
  const mine = sa?.rows.find(r => r.short.toUpperCase() === me.toUpperCase()) ?? null
  const myLeads = records.filter(r => isMyLead(r, me))
  const leadsThisMonth = myLeads.filter(r => createdMonthMY(r) === ym).length
  const leadTarget = leadTargets.get(me.toUpperCase()) ?? null
  const leadsShort = leadTarget != null && leadsThisMonth < leadTarget
  const perMonth = mine?.productivityTarget ?? null // e.g. 4.5 cars / month
  const ytdM = (m: number) => m <= month
  const mtdM = (m: number) => m === month
  const cardsFor = (period: 'YTD' | 'MTD', inPeriod: (m: number) => boolean, carSales: number | null, carTarget: number | null): Card[] => [
    { label: `${period} Sales / target`, actual: carSales, target: carTarget, vs: true, href: '/sales' },
    { label: `${period} TSS / target (15%)`, actual: rollup(kpi, 'tss', inPeriod), target: carSales == null ? null : r1(carSales * TSS_SHARE), vs: true },
    { label: `${period} SSI Outlet`, actual: rollup(kpi, 'ssi_outlet', inPeriod), vs: false },
    { label: `${period} SSI SA`, actual: rollup(kpi, 'ssi_sa', inPeriod), vs: false },
    { label: `${period} NPS`, actual: rollup(kpi, 'nps', inPeriod), vs: false },
    { label: `${period} 1st Yr renewal / target`, actual: rollup(kpi, 'ins_1st', inPeriod), target: rollup(kpi, 'ins_1st_target', inPeriod), vs: true },
    { label: `${period} Sub Yr renewal / target`, actual: rollup(kpi, 'ins_sub', inPeriod), target: rollup(kpi, 'ins_sub_target', inPeriod), vs: true },
    { label: `${period} Toyota MyApps / target`, actual: rollup(kpi, 'myapps', inPeriod), target: rollup(kpi, 'myapps_target', inPeriod), vs: true },
  ]
  const ytdCards = cardsFor('YTD', ytdM, mine?.salesYtd ?? null, perMonth == null ? null : r1(perMonth * month))
  const mtdCards = [
    ...cardsFor('MTD', mtdM, mine?.salesMtd ?? null, perMonth),
    { label: 'Leads keyed in / target', actual: leadsThisMonth, target: leadTarget, vs: true, href: '/leads' },
  ]

  // ③ to-do
  const noType = orders.filter(o => !o.input.payment_type)
  const needLou = orders.filter(o => o.input.payment_type === 'loan' && !o.lou)
  const noCar = orders.filter(o => !o.matched_chassis)
  const needProof = sales.filter(s => s.disbursement === 'awaiting')
  const todo: { n: number; text: string; href: string }[] = [
    { n: needProof.length, text: 'bank disbursement(s) waiting for your payment proof', href: '/sales' },
    { n: needLou.length, text: 'loan booking(s) still need the LoU attached', href: '/orders' },
    { n: noType.length, text: 'booking(s) without Order Type (Cash / Loan / PO) keyed in', href: '/orders' },
    { n: noCar.length, text: 'booking(s) not yet matched to a car', href: '/orders' },
  ].filter(t => t.n > 0)

  // ④ follow-ups due today or overdue
  const dueSoon = (r: Rec) => !!r.due_date && r.due_date <= today
  const leadFollow = myLeads.filter(r => isOpenLead(r) && dueSoon(r))
  const otherFollow = records.filter(r =>
    r.category && FOLLOW_CATS[r.category] &&
    String(r.meta?.advisor ?? '').toUpperCase() === me.toUpperCase() &&
    !DONE.includes((r.status || '').toLowerCase()) && dueSoon(r))
  const follow = [
    ...leadFollow.map(r => ({ r, kind: 'Lead', href: '/leads' })),
    ...otherFollow.map(r => ({ r, kind: FOLLOW_CATS[r.category!].label, href: FOLLOW_CATS[r.category!].href })),
  ].sort((a, b) => (a.r.due_date! < b.r.due_date! ? -1 : 1))

  // Sales-units leaderboard (YTD / MTD tabs) — every active advisor in the SA commitments list.
  const board: BoardEntry[] = (sa?.rows ?? []).map(r => ({
    short: r.short, full: r.full, id: adv.byShort.get(r.short.toUpperCase())?.toyota_id ?? null, ytd: r.salesYtd, mtd: r.salesMtd,
  }))

  return (
    <>
      {previewOf ? (
        <div className="banner info">Viewing <b>{previewOf}</b>’s dashboard, exactly as they see it. <Link href="/">← Back to my dashboard</Link></div>
      ) : null}
      <h1 className="ph">My Dashboard</h1>
      <p className="cap">Hi {user.name.split(' ')[0]} — your month, your pipeline, and what to do today.</p>

      {/* ⏱ Bank follow-up timers — financed cars delivered but not yet disbursed (owner, 16 Dec 2026) */}
      {(() => {
        const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
        const steps = new Map(records.filter(r => r.category === 'disb').map(r => [String(r.meta?.chassis), r.meta ?? {}]))
        const mine = records.filter(r => r.category === 'cash_in' && r.meta?.kind === 'bank_disbursement' && (r.status || '').toLowerCase() === 'waiting' && adv.short(r.meta?.advisor) === me)
        const items = mine.map(r => {
          const st: any = steps.get(String(r.meta?.chassis)) ?? {}
          const days = st.delivered_on && !st.no_timer ? Math.round((Date.parse(today) - Date.parse(st.delivered_on)) / 86400_000) : null
          return { r, st, days }
        })
        const timed = items.filter(x => x.days != null).sort((a, b) => (b.days ?? 0) - (a.days ?? 0))
        const notDelivered = items.filter(x => !x.st.delivered_on && !x.st.no_timer).length
        if (!timed.length && !notDelivered) return null
        return (
          <div className={`banner ${timed.some(x => (x.days ?? 0) > 7) ? 'warn' : 'info'} sos-notice`}>
            <b>⏱ Bank follow-ups</b>
            <ul>
              {timed.map(x => (
                <li key={x.r.id}>
                  <b>{x.r.meta?.customer}</b> ({x.r.meta?.bank ?? 'bank'}) — <b className={(x.days ?? 0) > 7 ? 'neg' : ''}>day {x.days}</b> since delivery · {x.st.submitted_on ? 'documents submitted — get the disbursement slip from the bank officer and upload it' : 'submit the documents to the bank'}
                </li>
              ))}
              {notDelivered ? <li>{notDelivered} financed car{notDelivered === 1 ? '' : 's'} without a delivery date yet — key it in to start the timer.</li> : null}
            </ul>
            <a href="/cash-in">Open Disbursement</a>
          </div>
        )
      })()}

      {/* 🆘 SOS updates from management (last 14 days) */}
      {(() => {
        const since = new Date(Date.now() - 14 * 86400_000).toISOString()
        const mine = records.filter(r => r.category === 'sos' && String(r.meta?.advisor ?? '') === me)
          .filter(r => r.status !== 'answered' || String(r.meta?.reply?.at ?? '') >= since)
        if (!mine.length) return null
        return (
          <div className="banner info sos-notice">
            <b>🆘 Your SOS cases</b>
            <ul>
              {mine.map(r => (
                <li key={r.id}>
                  <b>{r.title}</b> — {r.status === 'open' ? 'sent, waiting for management'
                    : r.status === 'evaluating' ? 'being evaluated, reported to the bosses'
                    : r.meta?.reply?.decision === 'counter' ? <>counter-offer approved: <b>RM {Number(r.meta.reply.amount ?? 0).toLocaleString('en-MY')}</b> — {r.meta.reply.message}</>
                    : <>declined — {r.meta?.reply?.message}</>}
                </li>
              ))}
            </ul>
            <a href="/leads">Open Leads</a>
          </div>
        )
      })()}

      {/* ① Scorecard — YTD, then MTD */}
      <ScoreRow title={`My ${year} year to date (Jan–${MONTHS[month - 1]})`} cards={ytdCards} />
      {board.length ? <SalesLeaderboard entries={board} me={me} /> : null}
      <ScoreRow title={`My ${MONTHS[month - 1]} month to date`} cards={mtdCards} />
      {leadTarget != null && leadsShort ? (
        <p className="cap" style={{ marginTop: -14 }}>
          <b>{leadTarget - leadsThisMonth}</b> more lead{leadTarget - leadsThisMonth === 1 ? '' : 's'} to key in this month.
        </p>
      ) : null}
      {previewOf ? null : <AddLeadForm sources={LEAD_SOURCES} activities={activityChoices(records)} />}

      {/* ② Pipeline */}
      <FunnelBar title="My car sales pipeline" stages={funnel.stages} />

      {/* ③ To-do today */}
      <section className="abox">
        <header className="abox-h"><h2>My to-do today</h2><span className="abox-count">{todo.reduce((s, t) => s + t.n, 0)}</span></header>
        <div className="abox-b">
          {todo.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>All caught up on your bookings and sales. 🎉</p>
          ) : (
            <ul className="todo-list">
              {todo.map(t => (
                <li key={t.text}><Link href={t.href}><b>{t.n}</b> {t.text} →</Link></li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* ④ Follow-ups */}
      <section className="abox">
        <header className="abox-h"><h2>My follow-ups — today &amp; overdue</h2><span className="abox-count">{follow.length}</span></header>
        <div className="abox-b flush">
          {follow.length === 0 ? (
            <p className="muted" style={{ margin: 14 }}>No follow-ups due. Set a “Follow up by” date when you add a lead.</p>
          ) : (
            <table className="tbl">
              <thead><tr><th>Due</th><th>What</th><th>Who</th><th>Next step</th></tr></thead>
              <tbody>
                {follow.map(({ r, kind, href }) => {
                  const late = r.due_date! < today
                  return (
                    <tr key={r.id}>
                      <td data-label="Due" className={late ? 'pct-behind' : undefined}>{late ? fmtDate(r.due_date) : 'Today'}</td>
                      <td data-label="What"><Link href={href}>{kind}</Link></td>
                      <td data-label="Who">{r.title}{r.meta?.phone ? <span className="muted"> · {r.meta.phone}</span> : null}</td>
                      <td data-label="Next step">{r.meta?.next ?? r.notes ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

    </>
  )
}
