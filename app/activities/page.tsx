// 📅 Activities — the top of the owner's funnel: activities → leads → orders (+ stock) → sales.
// Sections (agreed 16 Dec 2026):
//   ① 5 boxes · ② Targets worked back from the sales target · ③ the month's activities (add / edit)
//   ④ Results by activity type (cost per lead / per order) · ⑤ What to push (slow variants from Stock)
//   ⑥ SA activity board.
// Activities live in `records` (category 'activity'); a lead links to one via lead.meta.activity_id.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getRecords } from '@/lib/records'
import { getAdvisors } from '@/lib/advisors'
import { supabase } from '@/lib/supabase'
import { MODEL_GROUPS } from '@/lib/model-defs'
import { getStockList } from '@/lib/dealer/stock-list'
import { getVariantClearance } from '@/lib/dealer/stock-variants'
import { createdMonthMY } from '@/lib/leads'
import { dmy } from '@/lib/fmt-date'
import {
  ACTIVITY_TYPES, OUTLET_ACTIVITY_RULE, leadPlan, isOrderLead, isTestDrive, leadActivityId, toActivity, typeLabel, type Activity,
} from '@/lib/activities'
import ActivityForm from '@/app/_components/ActivityForm'
import { deleteActivity, setActivityStatus } from './actions'
import { removeMockData } from '@/app/leads/actions'

export const dynamic = 'force-dynamic'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const rmFmt = (n: number | null) => (n == null ? '—' : 'RM ' + Math.round(n).toLocaleString('en-MY'))
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

export default async function Activities({ searchParams }: { searchParams: Promise<{ m?: string; edit?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const thisMonth = today.slice(0, 7)
  const ym = typeof sp.m === 'string' && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : thisMonth
  const [y, mo] = ym.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  const weeks = Math.round(daysInMonth / 7)
  const isAdvisor = user.role === 'advisor'

  const [records, adv, outlet, stock] = await Promise.all([
    getRecords(),
    getAdvisors(),
    supabase.from('outlet_targets').select('*').eq('year', y).eq('month', mo).maybeSingle().then(r => r.data as any, () => null),
    getStockList(user).catch(() => null),
  ])
  const variants = stock ? await getVariantClearance(stock.cars, stock.openBookings).catch(() => []) : []
  const me = isAdvisor ? adv.short(user.advisor_name) : ''

  const all = records.filter(r => r.category === 'activity').map(toActivity)
  const inMonth = (a: Activity) => !!a.date && (a.date.slice(0, 7) === ym || (!!a.end && a.date.slice(0, 7) <= ym && a.end.slice(0, 7) >= ym))
  const acts = all.filter(inMonth).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  const live = acts.filter(a => a.status !== 'cancelled')
  const leads = records.filter(r => r.category === 'lead')
  const leadsOf = (id: number) => leads.filter(l => leadActivityId(l) === id)
  const resultOf = (list: Activity[]) => {
    const ids = new Set(list.map(a => a.id))
    const ls = leads.filter(l => { const id = leadActivityId(l); return id != null && ids.has(id) })
    const cost = list.reduce((n, a) => n + (a.cost ?? 0), 0)
    const budget = list.reduce((n, a) => n + (a.budget ?? 0), 0)
    const orders = ls.filter(isOrderLead).length
    return { n: list.length, done: list.filter(a => a.status === 'done').length, leads: ls.length, td: ls.filter(isTestDrive).length, orders, cost, budget }
  }
  const month = resultOf(live)

  // ── Targets worked back from the sales target ──
  const salesT = outlet?.sales != null ? Number(outlet.sales) : null
  const orderT = outlet?.orders != null ? Number(outlet.orders) : null
  const sas = adv.list.filter(a => a.active && /advisor/i.test(a.role ?? '') && a.short_name.toUpperCase() !== 'OFFICE')
  const plan = leadPlan(records, orderT, sas.length, thisMonth)
  const { prev2, realRate, rate, leadsNeeded, perSa } = plan
  const leadsThisMonth = leads.filter(l => createdMonthMY(l) === ym).length
  const countType = (t: string) => live.filter(a => a.type === t).length
  const saSessions = live.filter(a => (a.type === 'canvassing' || a.type === 'database') && a.sa).length
  const ruleRows: { label: string; target: number; actual: number }[] = [
    { label: 'Roadshows / mall displays', target: OUTLET_ACTIVITY_RULE.roadshow, actual: countType('roadshow') },
    { label: 'Showroom events / test-drive days', target: OUTLET_ACTIVITY_RULE.showroom, actual: countType('showroom') },
    { label: `Social media posts / ads (weekly)`, target: OUTLET_ACTIVITY_RULE.socialPerWeek * weeks, actual: countType('social') },
    { label: `SA canvassing / database sessions (${sas.length} SAs × ${weeks} weeks)`, target: OUTLET_ACTIVITY_RULE.saSessionsPerWeek * weeks * sas.length, actual: saSessions },
  ]
  const actTarget = ruleRows.reduce((n, r) => n + r.target, 0)

  // ── Results by type ──
  const byType = ACTIVITY_TYPES.map(t => ({ t, r: resultOf(live.filter(a => a.type === t.key)) }))
  const per = (cost: number, n: number) => (cost > 0 && n > 0 ? cost / n : null)

  // ── SA board ──
  const saRows = sas.map(a => {
    const mine = live.filter(x => x.sa === a.short_name)
    const sessions = mine.filter(x => x.type === 'canvassing' || x.type === 'database').length
    const myLeads = leads.filter(l => String(l.meta?.advisor ?? '') === a.short_name && createdMonthMY(l) === ym)
    const fromAct = myLeads.filter(l => leadActivityId(l) != null).length
    return { sa: a.short_name, acts: mine.length, done: mine.filter(x => x.status === 'done').length, sessions, leads: myLeads.length, fromAct }
  }).sort((a, b) => b.sessions - a.sessions || b.acts - a.acts || b.fromAct - a.fromAct || a.sa.localeCompare(b.sa))

  const editRow = sp.edit ? all.find(a => String(a.id) === sp.edit) ?? null : null
  const canEditRow = (a: Activity) => !isAdvisor || a.sa === me
  const monthLink = (n: number) => `/activities?m=${addMonths(ym, n)}`
  const cell = (n: number) => (n ? n : <span className="muted">—</span>)

  return (
    <>
      <h1 className="ph">Activities 📅</h1>
      <p className="cap">Marketing and sales activities — the start of the funnel: <b>activities → leads → orders → sales</b>.</p>

      {records.some(r => r.meta?.mock === true) ? (
        <div className="banner warn mock-banner">
          <span>🧪 <b>Showing mock data</b> — sample activities and leads marked MOCK, for checking the system. Real data is untouched.</span>
          {user.role === 'owner' || user.role === 'manager' ? (
            <form action={removeMockData}><button type="submit" className="btn sm">Remove mock data</button></form>
          ) : null}
        </div>
      ) : null}

      <nav className="stock-tabs" aria-label="Month">
        <Link href={monthLink(-1)}>‹ {MON[(mo + 10) % 12]}</Link>
        <Link href={`/activities?m=${ym}`} className="on" aria-current="page">{MONTH[mo - 1]} <span>{y}</span></Link>
        {ym < thisMonth ? <Link href={monthLink(1)}>{MON[mo % 12]} ›</Link> : <Link href={monthLink(1)}>{MON[mo % 12]} › <span>plan ahead</span></Link>}
      </nav>

      <div className="tss-page">
        <div className="tss-kpis order-kpis">
          <div className={`tk${month.n < actTarget ? ' tk-below' : ''}`}>
            <p className="tk-l">Activities this month</p>
            <p className="tk-v">{month.n} / {actTarget}</p>
            <p className="tk-s">{month.done} done · {month.n - month.done} planned · target from the activity rule below</p>
          </div>
          <div className={`tk${leadsNeeded != null && month.leads < leadsNeeded ? ' tk-below' : ''}`}>
            <p className="tk-l">Leads from activities</p>
            <p className="tk-v">{month.leads}{leadsNeeded != null ? <small> / {leadsNeeded}</small> : null}</p>
            <p className="tk-s">{leadsThisMonth} leads keyed in this month in total · {leadsThisMonth - month.leads} not linked to an activity</p>
          </div>
          <div className="tk">
            <p className="tk-l">Test drives</p>
            <p className="tk-v">{month.td}</p>
            <p className="tk-s">leads from activities that reached appointment / test drive</p>
          </div>
          <div className="tk">
            <p className="tk-l">Orders from activities</p>
            <p className="tk-v">{month.orders}{orderT != null ? <small> / {orderT}</small> : null}</p>
            <p className="tk-s">leads from activities marked closed (order signed)</p>
          </div>
          <div className="tk">
            <p className="tk-l">Cost per order</p>
            <p className="tk-v">{per(month.cost, month.orders) == null ? '—' : rmFmt(per(month.cost, month.orders))}</p>
            <p className="tk-s">{rmFmt(month.cost)} spent of {rmFmt(month.budget)} budget · {per(month.cost, month.leads) == null ? 'no cost per lead yet' : `${rmFmt(per(month.cost, month.leads))} per lead`}</p>
          </div>
        </div>

        <p className="rowlabel">Targets · worked back from the {MONTH[mo - 1]} sales target</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">TARGETS</span></div>
            <span className="lb-title">Sales → orders → leads → activities · {MON[mo - 1]} {y}</span>
          </header>
          <div className="act-targets">
            <table className="tbl age-grid">
              <thead><tr><th>Step</th><th>{MON[mo - 1]} target</th><th>So far</th><th>How it’s worked out</th></tr></thead>
              <tbody>
                <tr><td><b>Sales</b></td><td><b>{salesT ?? '—'}</b></td><td className="muted">Sales tab</td><td className="cap">Hiewa Sales — Targets &amp; Commitments › Outlet</td></tr>
                <tr><td><b>Orders needed</b></td><td><b>{orderT ?? '—'}</b></td><td className="muted">Orders tab</td><td className="cap">Hiewa Order — Targets &amp; Commitments › Outlet</td></tr>
                <tr><td><b>Lead → order rate</b></td><td><b>{Math.round(rate * 1000) / 10}%</b></td><td className="muted">—</td><td className="cap">{realRate == null ? `Starting guess (20%) — replaced by your real rate once ${MON[(Number(prev2[0].slice(5, 7)) + 11) % 12]}–${MON[(Number(prev2[1].slice(5, 7)) + 11) % 12]} have 30+ leads (${plan.recent} so far)` : `Your real rate: ${plan.recentOrders} orders from ${plan.recent} leads in the last 2 months`}</td></tr>
                <tr><td><b>Leads needed</b></td><td><b>{leadsNeeded ?? '—'}</b></td><td className={leadsNeeded != null && leadsThisMonth < leadsNeeded ? 'neg' : ''}>{leadsThisMonth}</td><td className="cap">Orders needed ÷ lead → order rate</td></tr>
                <tr><td><b>Leads per SA</b></td><td><b>{perSa ?? '—'}</b></td><td className="muted">see SA board</td><td className="cap">Leads needed ÷ {sas.length} active SAs (about {perSa != null ? Math.round(perSa / weeks) : '—'} a week each)</td></tr>
                {ruleRows.map(r => (
                  <tr key={r.label}><td>{r.label}</td><td><b>{r.target}</b></td><td className={r.actual < r.target ? 'neg' : 'pct-ok'}><b>{r.actual}</b></td><td className="cap">Starting activity rule — adjust once results show which types bring orders</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lb-note model-note">No cost target yet — after 2 months, the “Results by activity type” card shows cost per lead and per order for each type, so a ceiling can be set from real numbers.</p>
        </section>
      </div>

      <ActivityForm
        types={ACTIVITY_TYPES.map(t => ({ key: t.key, label: t.label }))}
        models={MODEL_GROUPS}
        advisors={isAdvisor ? undefined : sas.map(a => a.short_name)}
        edit={editRow && canEditRow(editRow) ? editRow : null}
      />

      <div className="tss-page">
        <p className="rowlabel">{MONTH[mo - 1]} activities · {acts.length}</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">ACTIVITIES</span></div>
            <span className="lb-title">{MON[mo - 1]} {y} · leads, test drives and orders from each</span>
          </header>
          {acts.length === 0 ? (
            <p className="lb-note">No activities for {MONTH[mo - 1]} yet — press “＋ Add an activity” above.</p>
          ) : (
            <table className="tbl age-grid act-tbl">
              <thead><tr><th>Date</th><th>Activity</th><th>SA</th><th>Models pushed</th><th>Budget / cost</th><th className="grp-split">Leads</th><th>Test drives</th><th>Orders</th><th>Status</th><th /></tr></thead>
              <tbody>
                {acts.map(a => {
                  const ls = leadsOf(a.id)
                  return (
                    <tr key={a.id} className={a.status === 'cancelled' ? 'act-cancel' : ''}>
                      <td>{dmy(a.date)}{a.end && a.end !== a.date ? <span className="dt-sub">to {dmy(a.end)}</span> : null}</td>
                      <td><b>{a.name}</b>{records.find(r => r.id === a.id)?.meta?.mock ? <span className="pill mock">MOCK</span> : null}<span className="dt-sub">{typeLabel(a.type)}{a.place ? ` · ${a.place}` : ''}</span></td>
                      <td>{a.sa ?? <span className="muted">Team</span>}</td>
                      <td>{a.models.length ? a.models.join(', ') : <span className="muted">—</span>}</td>
                      <td>{rmFmt(a.budget)}<span className="dt-sub">{a.cost != null ? `spent ${rmFmt(a.cost)}` : 'not spent yet'}</span></td>
                      <td className="grp-split">{cell(ls.length)}</td>
                      <td>{cell(ls.filter(isTestDrive).length)}</td>
                      <td>{cell(ls.filter(isOrderLead).length)}</td>
                      <td><span className={`pill ${a.status === 'done' ? 'paid' : a.status === 'cancelled' ? 'rejected' : 'pending'}`}>{a.status}</span></td>
                      <td className="act-btns">
                        {canEditRow(a) ? (
                          <>
                            {a.status === 'planned' ? (
                              <form action={setActivityStatus}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value="done" /><button className="btn ghost sm" type="submit">Mark done</button></form>
                            ) : null}
                            <Link href={`/activities?m=${ym}&edit=${a.id}`} className="btn ghost sm">Edit</Link>
                            {can.delete(user.role) ? (
                              <form action={deleteActivity}><input type="hidden" name="id" value={a.id} /><button className="btn ghost sm" type="submit" title="Delete this activity">Delete</button></form>
                            ) : null}
                          </>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <p className="lb-note model-note">Leads count when the SA picks this activity under “From activity” on the lead form. Test drive = lead reached appointment; order = lead marked closed.</p>
        </section>

        <p className="rowlabel">Results by activity type · which activities sell cars</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY TYPE</span></div>
            <span className="lb-title">Results · {MON[mo - 1]} {y}</span>
          </header>
          <table className="tbl age-grid">
            <thead><tr><th>Type</th><th>Activities</th><th>Spent</th><th className="grp-split">Leads</th><th>Test drives</th><th>Orders</th><th className="grp-split">Cost per lead</th><th>Cost per order</th></tr></thead>
            <tbody>
              {byType.map(({ t, r }) => (
                <tr key={t.key}>
                  <td><b>{t.label}</b><span className="dt-sub">{t.purpose}</span></td>
                  <td>{cell(r.n)}</td>
                  <td>{r.cost ? rmFmt(r.cost) : <span className="muted">—</span>}</td>
                  <td className="grp-split">{cell(r.leads)}</td>
                  <td>{cell(r.td)}</td>
                  <td>{cell(r.orders)}</td>
                  <td className="grp-split">{per(r.cost, r.leads) == null ? <span className="muted">—</span> : rmFmt(per(r.cost, r.leads))}</td>
                  <td>{per(r.cost, r.orders) == null ? <span className="muted">—</span> : rmFmt(per(r.cost, r.orders))}</td>
                </tr>
              ))}
              <tr className="age-total">
                <td><b>Total</b></td><td><b>{month.n}</b></td><td><b>{rmFmt(month.cost)}</b></td>
                <td className="grp-split"><b>{month.leads}</b></td><td><b>{month.td}</b></td><td><b>{month.orders}</b></td>
                <td className="grp-split"><b>{per(month.cost, month.leads) == null ? '—' : rmFmt(per(month.cost, month.leads))}</b></td>
                <td><b>{per(month.cost, month.orders) == null ? '—' : rmFmt(per(month.cost, month.orders))}</b></td>
              </tr>
            </tbody>
          </table>
        </section>

        <p className="rowlabel">What to push · slowest stock from the Stock tab — plan activities around these</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">PUSH</span></div>
            <span className="lb-title">Free cars slowest to clear · <Link href="/stock" className="mb-link">open Stock</Link></span>
          </header>
          {variants.length === 0 ? <p className="lb-note">No free cars to push right now.</p> : (
            <table className="tbl age-grid">
              <thead><tr><th>Variant</th><th>Free units</th><th>Oldest</th><th>Days to clear</th><th>Suggested push</th></tr></thead>
              <tbody>
                {variants.slice(0, 6).map(v => (
                  <tr key={v.code}>
                    <td><b>{v.group}</b><span className="dt-sub">{v.code}</span></td>
                    <td><b>{v.ffs}</b></td>
                    <td>{v.oldest == null ? <span className="muted">not arrived</span> : <span className={v.oldest > 90 ? 'neg' : ''}>{v.oldest} days</span>}</td>
                    <td>{v.days == null ? <b className="neg">no sales</b> : v.days > 180 ? <b className="neg">180+ days</b> : <span className={v.days > 90 ? 'neg' : ''}><b>{v.days}</b> days</span>}</td>
                    <td className={`variant-act${v.action.bad ? ' neg' : ''}`}>{v.action.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <p className="rowlabel">SA activity board · canvassing / database sessions and leads this month</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY SA</span></div>
            <span className="lb-title">{MON[mo - 1]} {y} · target {OUTLET_ACTIVITY_RULE.saSessionsPerWeek * weeks} sessions and {perSa ?? '—'} leads each</span>
          </header>
          <table className="tbl age-grid">
            <thead><tr><th>SA</th><th>Activities in charge</th><th>Canvassing / database sessions</th><th className="grp-split">Leads keyed in</th><th>From activities</th></tr></thead>
            <tbody>
              {saRows.map(r => (
                <tr key={r.sa} className={isAdvisor && r.sa === me ? 'lb-mine' : ''}>
                  <td><b>{r.sa}</b></td>
                  <td>{cell(r.acts)}{r.acts ? <span className="dt-sub">{r.done} done</span> : null}</td>
                  <td className={r.sessions < OUTLET_ACTIVITY_RULE.saSessionsPerWeek * weeks ? 'neg' : 'pct-ok'}><b>{r.sessions}</b> / {OUTLET_ACTIVITY_RULE.saSessionsPerWeek * weeks}</td>
                  <td className={`grp-split${perSa != null && r.leads < perSa ? ' neg' : ''}`}><b>{r.leads}</b>{perSa != null ? ` / ${perSa}` : ''}</td>
                  <td>{cell(r.fromAct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  )
}

