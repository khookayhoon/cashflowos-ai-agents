// 🎯 Leads — the second step of the owner's funnel: activities → LEADS → orders → sales.
// Agreed 16 Dec 2026:
//   stages New → Contacted → Test drive → Order signed (+ Nurture, Lost with reason);
//   "Order signed" links the real RCO from STM; 5 boxes; BY STAGE and BY SOURCE cards;
//   SA board (This month / Follow-ups); lead list with quick pills and an Update control;
//   one lead target per SA (Activities' calculation, overridden on Targets & Reference).
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { getRecords, type Rec } from '@/lib/records'
import { getAdvisors } from '@/lib/advisors'
import { supabase } from '@/lib/supabase'
import { getModelGroupMap } from '@/lib/models'
import { groupOf } from '@/lib/model-defs'
import {
  LEAD_SOURCES, LEAD_STAGES2, LOST_REASONS, LOAN_CHECK, TIMELINE, OBJECTIONS, HEAT_LABEL, dealOf, leadHeat, rcoPending, completeness, missingFor, lastTouched, keyedOn, isMock, followLog, loanFirst, loanApprovedNoOrder, daysSinceApproval, createdMonthMY, followUpState, getLeadTargets, isMyLead, leadAdvisor, leadStage, reachedTestDrive,
  isOrderStage, stageLabel,
} from '@/lib/leads'
import { activityChoices, leadActivityId, leadPlan, toActivity } from '@/lib/activities'
import { dmy } from '@/lib/fmt-date'
import AddLeadForm from '@/app/_components/AddLeadForm'
import LeadActions, { type RcoOption } from '@/app/_components/LeadActions'
import LeadBoard, { type LeadBoardEntry } from '@/app/_components/LeadBoard'
import LeadDeal from '@/app/_components/LeadDeal'
import { removeMockData } from './actions'
import UrlSelect from '@/app/_components/UrlSelect'
import LeadSos from '@/app/_components/LeadSos'
import SosControls from '@/app/_components/SosControls'
import TelegramLink from '@/app/_components/TelegramLink'
import { toSos, rmText, type Sos } from '@/lib/sos'

export const dynamic = 'force-dynamic'

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const QUICK: Array<[string, string]> = [['hot', 'Hot'], ['overdue', 'Overdue follow-up'], ['stale', 'New, not contacted in 48 h'], ['td', 'Test drive done, no order'], ['stock', 'Model in stock'], ['rco', 'Order signed — RCO to link'], ['loan', 'Loan before order'], ['approved', 'Loan approved, no order'], ['all', 'Show closed (order / lost)']]
// Name words that don't help matching a lead to an order.
const HEAT_RANK: Record<string, number> = { hot: 3, warm: 2, cold: 1, none: 0 }
const STOP = new Set(['BIN', 'BINTI', 'BT', 'BN', 'A/L', 'A/P', 'AL', 'AP', 'SDN', 'BHD', 'MR', 'MS', 'MDM'])
const words = (s: string | null | undefined) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w))

export default async function Leads({ searchParams }: { searchParams: Promise<{ sa?: string; f?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const isAdvisor = user.role === 'advisor'
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const thisMonth = today.slice(0, 7)
  const [y, mo] = thisMonth.split('-').map(Number)
  const day = Number(today.slice(8, 10))
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate()

  const [rows, adv, outlet, overrides, map, openOrders, freeStock] = await Promise.all([
    getRecords(),
    getAdvisors(),
    supabase.from('outlet_targets').select('*').eq('year', y).eq('month', mo).maybeSingle().then(r => r.data as any, () => null),
    getLeadTargets(y, mo),
    getModelGroupMap(),
    supabase.from('dealer_orders').select('rco_no,rco_date,customer_name,advisor_name,model_code').eq('active', true).order('rco_date', { ascending: false }).limit(1000).then(r => r.data ?? []),
    supabase.from('dealer_stock').select('model_code,rco_no,stock_type').eq('active', true).limit(2000).then(r => r.data ?? []),
  ])
  const soldMtd = (await supabase.from('dealer_sales').select('rco_no,rco_date,advisor_name,advisor_code,customer_name').gte('rco_date', `${thisMonth}-01`).limit(2000)).data ?? []
  const me = isAdvisor ? adv.short(user.advisor_name) : ''
  const sas = adv.list.filter(a => a.active && /advisor/i.test(a.role ?? '') && a.short_name.toUpperCase() !== 'OFFICE')
  const plan = leadPlan(rows, outlet?.orders != null ? Number(outlet.orders) : null, sas.length, thisMonth)
  const targetOf = (sa: string) => overrides.get(sa.toUpperCase()) ?? plan.perSa

  const allLeads = rows.filter(r => r.category === 'lead' && (!isAdvisor || isMyLead(r, me)))
  const mtd = allLeads.filter(r => createdMonthMY(r) === thisMonth)
  // 🆘 SOS cases (tough discount cases) — latest case per lead for the list; queue for management.
  const sosAll: Sos[] = rows.filter(r => r.category === 'sos').map(toSos).filter(c => !isAdvisor || c.advisor === me)
  const sosByLead = new Map<number, Sos>()
  for (const c of [...sosAll].sort((a, b) => a.raised_at.localeCompare(b.raised_at))) sosByLead.set(c.lead_id, c)
  const sosQueue = sosAll.filter(c => c.status !== 'answered').sort((a, b) => (a.decide_by ?? '9999').localeCompare(b.decide_by ?? '9999') || a.raised_at.localeCompare(b.raised_at))
  const sosMonth = sosAll.filter(c => c.raised_at.slice(0, 7) === thisMonth)
  const canAnswer = user.role === 'owner' || user.role === 'manager'
  // Our discount limit per model group (Comm Rates › Max Discount) — management only.
  const commRates: any[] = rows.find(r => r.category === 'comm_config')?.meta?.rates ?? []
  const limitFor = (model: string | null) => {
    const xs = commRates.filter(x => x.model_group === model && x.max_discount != null).map(x => Number(x.max_discount))
    return xs.length ? (Math.min(...xs) === Math.max(...xs) ? rmText(xs[0]) : `${rmText(Math.min(...xs))}–${rmText(Math.max(...xs))}`) : 'not set'
  }
  const leadsById = new Map(rows.filter(r => r.category === 'lead').map(r => [r.id, r]))
  const myTg = rows.find(r => (r as any).sync_key === `tg:${user.email.toLowerCase()}`)?.meta?.chat_id ?? null
  const acts = new Map(rows.filter(r => r.category === 'activity').map(r => [r.id, toActivity(r)]))
  const sourceOf = (r: Rec) => { const a = leadActivityId(r); return a && acts.get(a) ? `Activity: ${acts.get(a)!.name}` : String(r.meta?.source || 'Not set') }
  const hoursOld = (r: Rec) => (Date.now() - new Date(r.created_at).getTime()) / 3600_000
  const isStale = (r: Rec) => leadStage(r) === 'new' && hoursOld(r) > 48
  const overdueDays = (r: Rec) => (followUpState(r, today) === 'overdue' && r.due_date ? Math.round((Date.parse(today) - Date.parse(r.due_date)) / 86400_000) : null)
  const inStockGroups = new Set(freeStock.filter((s: any) => !s.rco_no && String(s.stock_type).toUpperCase() === 'STOCK').map((s: any) => groupOf(map, s.model_code)))

  // ── Boxes (this month's leads) ──
  const td = mtd.filter(reachedTestDrive).length
  const orders = mtd.filter(isOrderStage).length
  const lost = mtd.filter(r => leadStage(r) === 'lost')
  const reasons = new Map<string, number>()
  for (const r of lost) reasons.set(String(r.meta?.lost_reason ?? 'Other'), (reasons.get(String(r.meta?.lost_reason ?? 'Other')) ?? 0) + 1)
  const topReason = [...reasons].sort((a, b) => b[1] - a[1])[0]
  const dueToday = allLeads.filter(r => followUpState(r, today) === 'today').length
  const overdue = allLeads.filter(r => followUpState(r, today) === 'overdue').length
  const myTarget = isAdvisor ? targetOf(me) : plan.leadsNeeded
  const pace = myTarget != null ? Math.round((myTarget * day) / daysInMonth) : null
  const pctOf = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null)

  // ── BY STAGE (this month's leads: how far they got) ──
  const reachedContacted = mtd.filter(r => leadStage(r) !== 'new').length
  const funnel: Array<[string, number]> = [['Leads keyed in', mtd.length], ['Contacted (or further)', reachedContacted], ['Test drive (or further)', td], ['Order signed', orders]]
  const nowAt = LEAD_STAGES2.map(s => [s.label, mtd.filter(r => leadStage(r) === s.key).length] as const)

  // ── BY SOURCE ──
  const srcMap = new Map<string, Rec[]>()
  for (const r of mtd) srcMap.set(sourceOf(r), [...(srcMap.get(sourceOf(r)) ?? []), r])
  const sources = [...srcMap].sort((a, b) => b[1].length - a[1].length)

  // ── SA board ──
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams()
    if (sp.sa) p.set('sa', sp.sa)
    if (sp.f) p.set('f', sp.f)
    for (const [k, v] of Object.entries(extra)) { if (v == null) p.delete(k); else p.set(k, v) }
    const t = p.toString()
    return t ? `/leads?${t}` : '/leads'
  }
  // ── Rule 1: lead first, then Toyota DMS (this month's orders: still open + already sold) ──
  const leadByRco = new Map(rows.filter(r => r.category === 'lead' && r.meta?.rco_no).map(r => [String(r.meta!.rco_no).toUpperCase(), r]))
  const seen = new Set<string>()
  type OrderCheck = { rco_no: string; rco_date: string; sa: string; customer: string | null; status: 'ok' | 'late' | 'none'; lead: Rec | null }
  const orderChecks: OrderCheck[] = []
  for (const o of [...(openOrders as any[]), ...(soldMtd as any[])]) {
    const rco = String(o.rco_no ?? '').toUpperCase()
    if (!rco || seen.has(rco) || !String(o.rco_date ?? '').startsWith(thisMonth)) continue
    seen.add(rco)
    const lead = leadByRco.get(rco) ?? null
    const sa = adv.short(o.advisor_name, o.advisor_code)
    if (isAdvisor && sa !== me) continue
    orderChecks.push({ rco_no: rco, rco_date: o.rco_date, sa, customer: o.customer_name, lead, status: !lead ? 'none' : keyedOn(lead) <= o.rco_date ? 'ok' : 'late' })
  }
  const daysSince = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86400_000)
  const openOf = (list: Rec[]) => list.filter(r => !['order', 'lost'].includes(leadStage(r)) || rcoPending(r))
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
  const board: LeadBoardEntry[] = (isAdvisor ? sas.filter(a => a.short_name === me) : sas).map(a => {
    const mine = allLeads.filter(r => leadAdvisor(r) === a.short_name)
    const m = mine.filter(r => createdMonthMY(r) === thisMonth)
    const od = mine.map(overdueDays).filter((d): d is number => d != null)
    return {
      sa: a.short_name, href: qs({ sa: sp.sa === a.short_name ? null : a.short_name }),
      leads: m.length, target: targetOf(a.short_name), td: m.filter(reachedTestDrive).length, orders: m.filter(isOrderStage).length,
      lost: m.filter(r => leadStage(r) === 'lost').length, overdue: od.length, oldestOverdue: od.length ? Math.max(...od) : null, stale: mine.filter(isStale).length,
      completeness: avg(openOf(mine).map(completeness)), missing: openOf(mine).filter(r => completeness(r) < 100).length,
      untouched: openOf(mine).filter(r => daysSince(lastTouched(r)) >= 7).length,
      orders_mtd: orderChecks.filter(c => c.sa === a.short_name).length, compliant: orderChecks.filter(c => c.sa === a.short_name && c.status === 'ok').length,
      late: orderChecks.filter(c => c.sa === a.short_name && c.status === 'late').length, noLead: orderChecks.filter(c => c.sa === a.short_name && c.status === 'none').length,
      loanFirst: mine.filter(loanFirst).length, approvedNoOrder: mine.filter(r => loanApprovedNoOrder(r) && (daysSinceApproval(r, today) ?? 99) > 3).length,
    }
  })

  // ── Lead list ──
  const quick = QUICK.some(([k]) => k === sp.f) ? sp.f! : ''
  const saFilter = !isAdvisor && sp.sa && sas.some(a => a.short_name === sp.sa) ? sp.sa : null
  const pillTest = (k: string, r: Rec) =>
    k === 'loan' ? loanFirst(r)
    : k === 'approved' ? loanApprovedNoOrder(r)
    : k === 'hot' ? leadHeat(r) === 'hot'
    : k === 'rco' ? rcoPending(r)
    : k === 'overdue' ? followUpState(r, today) === 'overdue'
    : k === 'stale' ? isStale(r)
    : k === 'td' ? leadStage(r) === 'test_drive'
    : k === 'stock' ? !['order', 'lost'].includes(leadStage(r)) && !!r.meta?.model && inStockGroups.has(String(r.meta.model) as any)
    : true
  const base = allLeads.filter(r => !saFilter || leadAdvisor(r) === saFilter)
  const listed = base
    .filter(r => (quick === 'all' || quick === 'rco' ? true : rcoPending(r) || !['order', 'lost'].includes(leadStage(r))))
    .filter(r => (quick && quick !== 'all' ? pillTest(quick, r) : true))
    .sort((a, b) => Number(rcoPending(b)) - Number(rcoPending(a)) || (overdueDays(b) ?? -1) - (overdueDays(a) ?? -1) || HEAT_RANK[leadHeat(b) ?? 'none'] - HEAT_RANK[leadHeat(a) ?? 'none'] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || b.created_at.localeCompare(a.created_at))
  const linked = new Set(allLeads.map(r => String(r.meta?.rco_no ?? '')).filter(Boolean))
  const rcoOptionsFor = (r: Rec): RcoOption[] => {
    const sa = leadAdvisor(r)
    const lw = words(r.title)
    return openOrders
      .filter((o: any) => adv.short(o.advisor_name) === sa && !linked.has(String(o.rco_no)))
      .map((o: any) => {
        const ow = new Set(words(o.customer_name))
        const suggested = lw.length > 0 && lw.every(w => ow.has(w))
        return { rco_no: o.rco_no, label: `${o.rco_no} · ${o.customer_name ?? '—'} · ${groupOf(map, o.model_code)} · ${dmy(o.rco_date)}`, suggested }
      })
      .sort((a, b) => Number(b.suggested) - Number(a.suggested))
  }
  const dealLine = (r: Rec) => {
    const d = dealOf(r)
    const bits: string[] = []
    if (d.timeline) bits.push(TIMELINE.find(t => t.key === d.timeline)?.label ?? '')
    if (d.payment === 'cash') bits.push('Cash')
    else if (d.payment === 'loan') bits.push(`Loan${d.loan_check ? ': ' + (LOAN_CHECK.find(x => x.key === d.loan_check)?.label ?? '') : ''}${d.bank ? ` (${d.bank})` : ''}`)
    if (d.trade_in) bits.push(`Trade-in ${d.trade_in}`)
    if (d.td_date) bits.push(`TD ${dmy(d.td_date)}`)
    if (d.quote_date) bits.push(`Quote ${dmy(d.quote_date)}`)
    if (d.objection && d.objection !== 'None') bits.push(`Objection: ${d.objection}`)
    if (d.tss_offered) bits.push(d.tss_offered === 'taken' ? 'TSS: taking it' : d.tss_offered === 'yes' ? 'TSS offered' : 'TSS not offered yet')
    return bits.filter(Boolean).join(' · ')
  }
  // Orders signed this month that no lead points to (deals never keyed in as leads).
  const unlinkedOrders = (openOrders as any[])
    .filter(o => String(o.rco_date ?? '').startsWith(thisMonth) && !linked.has(String(o.rco_no)))
    .filter(o => !isAdvisor || adv.short(o.advisor_name) === me)
  const unlinkedBy = new Map<string, any[]>()
  for (const o of unlinkedOrders) unlinkedBy.set(adv.short(o.advisor_name), [...(unlinkedBy.get(adv.short(o.advisor_name)) ?? []), o])
  const ordersMtdBy = new Map<string, number>()
  for (const o of (openOrders as any[]).filter(o => String(o.rco_date ?? '').startsWith(thisMonth))) ordersMtdBy.set(adv.short(o.advisor_name), (ordersMtdBy.get(adv.short(o.advisor_name)) ?? 0) + 1)
  const stagePill = (k: string) => (k === 'order' ? 'paid' : k === 'lost' ? 'rejected' : k === 'test_drive' ? 'pending' : k === 'nurture' ? '' : 'open')

  return (
    <>
      <h1 className="ph">Leads 🎯</h1>
      <p className="cap">{isAdvisor ? 'Your leads' : 'All leads'}: <b>New → Contacted → Test drive → Order signed</b> (or Nurture / Lost). Activities bring leads; leads become orders.</p>

      {rows.some(r => r.meta?.mock === true) ? (
        <div className="banner warn mock-banner">
          <span>🧪 <b>Showing mock data</b> — sample leads and activities marked MOCK, for checking the system. Real data is untouched.</span>
          {user.role === 'owner' || user.role === 'manager' ? (
            <form action={removeMockData}><button type="submit" className="btn sm">Remove mock data</button></form>
          ) : null}
        </div>
      ) : null}

      {!isAdvisor && (sosQueue.length || sosMonth.length) ? (
        <div className="tss-page">
          <p className="rowlabel">🆘 SOS — tough discount cases · {sosQueue.length} waiting{canAnswer ? ' for you' : ''}</p>
          <section className="lb-card model-card sos-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static sos-pill">SOS</span></div>
              <span className="lb-title">{sosMonth.length} this month · {sosMonth.filter(c => c.reply?.decision === 'counter').length} counter-offers · {sosMonth.filter(c => c.reply && leadsById.get(c.lead_id) && leadStage(leadsById.get(c.lead_id)!) === 'order').length} won after reply</span>
            </header>
            {sosQueue.length === 0 ? <p className="lb-note">No SOS waiting — all answered. 👍</p> : (
              <table className="tbl age-grid sos-tbl">
                <thead><tr><th>Lead · SA</th><th>Origin</th><th>Competitor</th><th>Their offer</th><th>Ours</th><th>Our limit</th><th>Decide by</th><th>Status</th></tr></thead>
                <tbody>
                  {sosQueue.map(c => (
                    <tr key={c.id}>
                      <td><b>{c.lead_name}</b>{leadsById.get(c.lead_id) && isMock(leadsById.get(c.lead_id)!) ? <span className="pill mock">MOCK</span> : null}<span className="dt-sub">{c.advisor} · {c.model ?? '—'}{c.variant ? ` · ${c.variant}` : ''}{c.colour ? ` · ${c.colour}` : ''}</span>{c.note ? <span className="dt-sub">“{c.note}”</span> : null}</td>
                      <td>{c.source ?? '—'}<span className="dt-sub">{c.area ?? '—'} · went first to {c.first_approach === 'competitor' ? 'the competitor' : 'us'}</span></td>
                      <td><b>{c.competitor}</b>{c.competitor_brand ? <span className="dt-sub">{c.competitor_brand}</span> : null}{c.proof_path ? <a className="dt-sub" href={`/sos/proof/${c.id}`} target="_blank" rel="noopener noreferrer">📄 quotation</a> : null}</td>
                      <td>{c.their_discount != null ? <><b>{rmText(c.their_discount)}</b> off</> : null}{c.their_otr != null ? <span className="dt-sub">OTR {rmText(c.their_otr)}</span> : null}{c.their_freebies ? <span className="dt-sub">+ {c.their_freebies}</span> : null}</td>
                      <td><b>{rmText(c.our_discount)}</b>{c.their_discount != null && c.our_discount != null ? <span className="dt-sub neg">gap {rmText(c.their_discount - c.our_discount)}</span> : null}</td>
                      <td>{limitFor(c.model)}</td>
                      <td>{c.decide_by ? <span className={c.decide_by <= today ? 'neg' : ''}>{dmy(c.decide_by)}</span> : <span className="muted">—</span>}<span className="dt-sub">raised {dmy(c.raised_at.slice(0, 10))}</span></td>
                      <td>
                        <span className={`pill ${c.status === 'open' ? 'rejected' : 'pending'}`}>{c.status === 'open' ? 'New' : 'Under evaluation'}</span>
                        {c.evaluated_by ? <span className="dt-sub">by {c.evaluated_by}</span> : null}
                        {canAnswer ? <SosControls id={c.id} status={c.status} /> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {sosMonth.length ? (
              <p className="lb-note model-note">Competitors this month: {[...sosMonth.reduce((m, c) => m.set(c.competitor, (m.get(c.competitor) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} (${n})`).join(' · ')}. “Our limit” = Max Discount in Comm Rates (management only).</p>
            ) : null}
          </section>
        </div>
      ) : null}

      <div className="tss-page">
        <div className="tss-kpis order-kpis">
          <div className={`tk${pace != null && mtd.length < pace ? ' tk-below' : ''}`}>
            <p className="tk-l">New leads this month</p>
            <p className="tk-v">{mtd.length}{myTarget != null ? <small> / {myTarget}</small> : null}</p>
            <p className="tk-s">{pace != null ? `${pace} expected by today (day ${day} of ${daysInMonth})` : 'No lead target yet'}</p>
          </div>
          <Link href={qs({ f: 'overdue' })} className={`tk tk-link${overdue ? ' tk-below' : ''}`}>
            <p className="tk-l">Follow-ups</p>
            <p className="tk-v">{overdue}<small> overdue</small></p>
            <p className="tk-s">{dueToday} due today · {allLeads.filter(isStale).length} new not contacted in 48 h</p>
          </Link>
          <div className="tk">
            <p className="tk-l">Test drives</p>
            <p className="tk-v">{td}{mtd.length ? <small> · {pctOf(td, mtd.length)}%</small> : null}</p>
            <p className="tk-s">of this month’s leads reached a test drive · <b>{allLeads.filter(r => leadHeat(r) === 'hot').length} hot</b> · {allLeads.filter(r => leadHeat(r) === 'warm').length} warm leads open</p>
          </div>
          <div className="tk">
            <p className="tk-l">Orders from leads</p>
            <p className="tk-v">{orders}{mtd.length ? <small> · {pctOf(orders, mtd.length)}%</small> : null}</p>
            <p className="tk-s">lead → order (linked to the RCO) · starting rate {Math.round(plan.rate * 100)}%{allLeads.filter(rcoPending).length ? <> · <span className="neg">{allLeads.filter(rcoPending).length} RCO to link</span></> : null}
              {' '}· {allLeads.filter(loanFirst).length} loan before order{(() => { const n = allLeads.filter(r => loanApprovedNoOrder(r) && (daysSinceApproval(r, today) ?? 99) > 3).length; return n ? <> · <span className="neg">{n} approved &gt; 3 days, no order</span></> : null })()}</p>
          </div>
          {(() => {
            const open = openOf(allLeads)
            const c = avg(open.map(completeness))
            const comp = orderChecks.length ? Math.round((orderChecks.filter(x => x.status === 'ok').length / orderChecks.length) * 100) : null
            return (
              <div className={`tk${(c != null && c < 80) || (comp != null && comp < 100) ? ' tk-below' : ''}`}>
                <p className="tk-l">Detail completeness</p>
                <p className="tk-v">{c == null ? '—' : `${c}%`}{comp != null ? <small> · lead-first {comp}%</small> : null}</p>
                <p className="tk-s">{open.filter(r => completeness(r) < 100).length} open leads missing details · {open.filter(r => daysSince(lastTouched(r)) >= 7).length} not updated 7 days · {lost.length} lost{topReason ? ` (${topReason[0]})` : ''}</p>
              </div>
            )
          })()}
        </div>

        <p className="rowlabel">Lead funnel · this month’s leads, how far they got</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY STAGE</span></div>
            <span className="lb-title">{MONTH[mo - 1]} {y} · {mtd.length} leads</span>
          </header>
          <table className="tbl age-grid">
            <thead><tr><th>Step</th><th>Leads</th><th>% of leads</th><th>From the step before</th></tr></thead>
            <tbody>
              {funnel.map(([label, n], i) => (
                <tr key={label}>
                  <td><b>{label}</b></td><td><b>{n}</b></td>
                  <td>{mtd.length ? `${pctOf(n, mtd.length)}%` : '—'}</td>
                  <td>{i === 0 ? <span className="muted">—</span> : funnel[i - 1][1] ? <span className={pctOf(n, funnel[i - 1][1])! < 50 ? 'neg' : ''}>{pctOf(n, funnel[i - 1][1])}%</span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="lb-note model-note">Where they are now: {nowAt.map(([l, n]) => `${l} ${n}`).join(' · ')}</p>
        </section>

        <p className="rowlabel">Leads by source · which sources turn into orders</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY SOURCE</span></div>
            <span className="lb-title">{MONTH[mo - 1]} {y}</span>
          </header>
          {sources.length === 0 ? <p className="lb-note">No leads keyed in this month yet.</p> : (
            <table className="tbl age-grid">
              <thead><tr><th>Source</th><th>Leads</th><th>Test drives</th><th>Orders</th><th>Lead → order</th><th>Lost</th></tr></thead>
              <tbody>
                {sources.map(([src, ls]) => (
                  <tr key={src}>
                    <td><b>{src}</b></td><td>{ls.length}</td><td>{ls.filter(reachedTestDrive).length}</td><td>{ls.filter(isOrderStage).length}</td>
                    <td>{pctOf(ls.filter(isOrderStage).length, ls.length)}%</td><td>{ls.filter(r => leadStage(r) === 'lost').length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <p className="rowlabel">SA leads · click a name to show their leads</p>
        <LeadBoard entries={board} monthLabel={MONTH[mo - 1].slice(0, 3)} active={saFilter ?? (isAdvisor ? me : null)} />

        <p className="rowlabel">Lead-first rule · every {MONTH[mo - 1]} order must have a lead keyed in before the order (in KKH OS first, then Toyota DMS)</p>
        <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">RULE</span></div>
            <span className="lb-title">{orderChecks.filter(c => c.status === 'ok').length} of {orderChecks.length} {MONTH[mo - 1].slice(0, 3)} orders followed the rule</span>
          </header>
          {orderChecks.length === 0 ? <p className="lb-note">No orders this month yet.</p> : (
            <>
              <table className="tbl age-grid">
                <thead><tr><th>SA</th><th>Orders this month</th><th className="grp-split">Lead first ✓</th><th>Keyed in late</th><th>No lead</th><th>Compliance</th><th>Orders breaking the rule</th></tr></thead>
                <tbody>
                  {[...new Set(orderChecks.map(c => c.sa))].map(sa => {
                    const cs = orderChecks.filter(c => c.sa === sa)
                    const ok = cs.filter(c => c.status === 'ok').length
                    const bad = cs.filter(c => c.status !== 'ok')
                    return { sa, cs, ok, bad, pct: Math.round((ok / cs.length) * 100) }
                  }).sort((a, b) => a.pct - b.pct || b.cs.length - a.cs.length).map(r => (
                    <tr key={r.sa}>
                      <td><b>{r.sa}</b></td><td>{r.cs.length}</td>
                      <td className="grp-split pct-ok">{r.ok || <span className="muted">—</span>}</td>
                      <td className={r.cs.filter(c => c.status === 'late').length ? 'neg' : ''}>{r.cs.filter(c => c.status === 'late').length || <span className="muted">—</span>}</td>
                      <td className={r.cs.filter(c => c.status === 'none').length ? 'neg' : ''}>{r.cs.filter(c => c.status === 'none').length || <span className="muted">—</span>}</td>
                      <td className={r.pct < 100 ? 'neg' : 'pct-ok'}><b>{r.pct}%</b></td>
                      <td className="cap">{r.bad.slice(0, 4).map(c => `${c.rco_no} ${c.customer ?? ''}${c.status === 'late' ? ' (late)' : ''}`).join(' · ')}{r.bad.length > 4 ? ` · +${r.bad.length - 4} more` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="lb-note model-note">✓ = a lead was keyed in on or before the RCO date. Late = the lead was keyed in after the order went into Toyota DMS. No lead = no lead is linked to the RCO. Fix: key in / find the lead and use “Order signed” to link the RCO (a late lead stays marked late).</p>
            </>
          )}
        </section>
      </div>

      {isAdvisor && !user.advisor_name ? null : <AddLeadForm sources={LEAD_SOURCES} advisors={isAdvisor ? undefined : sas.map(a => a.short_name)} activities={activityChoices(rows)} />}

      <p className="rowlabel" style={{ marginTop: 20 }}>{saFilter ? `${saFilter}’s leads` : isAdvisor ? 'Your leads' : 'All leads'} · most overdue follow-up first ({listed.length})</p>
      {isAdvisor ? null : (
        <div className="lead-safilter">
          <UrlSelect param="sa" label="Advisor" allLabel={`All advisors (${allLeads.length})`}
            options={sas.map(a => ({ value: a.short_name, label: `${a.short_name} (${allLeads.filter(r => leadAdvisor(r) === a.short_name).length})` }))} />
        </div>
      )}
      <div className="quick-f" role="group" aria-label="Quick filters">
        <span className="cap">Show only:</span>
        {QUICK.map(([k, label]) => (
          <Link key={k} href={qs({ f: quick === k ? null : k })} className={`qf${quick === k ? ' on' : ''}`}>{label} <b>{k === 'all' ? base.length : base.filter(r => pillTest(k, r)).length}</b></Link>
        ))}
        {saFilter ? <Link href={qs({ sa: null })} className="qf on">{saFilter} ×</Link> : null}
      </div>
      {listed.length === 0 ? (
        <div className="empty">{allLeads.length === 0 ? 'No leads yet — press “＋ Add a lead” above to key in the first one.' : 'No leads match this filter.'}</div>
      ) : (
        <table className="tbl lead-tbl">
          <thead><tr><th>Lead</th>{isAdvisor ? null : <th>SA</th>}<th>Source</th><th>Stage</th><th>Next follow-up</th><th>Keyed in · updated</th><th /></tr></thead>
          <tbody>
            {listed.map(r => {
              const st = leadStage(r)
              const od = overdueDays(r)
              return (
                <tr key={r.id}>
                  <td>
                    <b>{r.title}</b>{isMock(r) ? <span className="pill mock">MOCK</span> : null}{leadHeat(r) ? <span className={`pill heat-${leadHeat(r)}`}>{HEAT_LABEL[leadHeat(r)!]}</span> : null}
                    <span className="dt-sub">{[r.meta?.phone, r.meta?.model, dealOf(r).variant].filter(Boolean).join(' · ') || '—'}</span>
                    {dealLine(r) ? <span className="dt-sub">{dealLine(r)}</span> : null}
                    {(() => { const miss = missingFor(st === 'nurture' ? 'contacted' : st, r); return miss.length ? <span className="dt-sub neg">Missing: {miss.join(', ')}</span> : null })()}
                  </td>
                  {isAdvisor ? null : <td>{leadAdvisor(r) || '—'}</td>}
                  <td>{sourceOf(r)}</td>
                  <td>
                    <span className={`pill ${stagePill(st)}`}>{stageLabel(st)}</span>
                    {st === 'order' && r.meta?.rco_no ? <span className="dt-sub">{r.meta.rco_no}</span> : null}
                    {rcoPending(r) ? <span className="dt-sub neg">RCO to link</span> : null}
                    {(() => {
                      const c = sosByLead.get(r.id)
                      if (!c) return null
                      if (c.status === 'open') return <span className="dt-sub sos-st">🆘 SOS sent — waiting</span>
                      if (c.status === 'evaluating') return <span className="dt-sub sos-st">🆘 Being evaluated — reported to the bosses</span>
                      return <span className={`dt-sub sos-st ${c.reply?.decision === 'counter' ? 'pct-ok' : 'neg'}`}>🆘 {c.reply?.decision === 'counter' ? `Counter-offer ${rmText(c.reply.amount)}` : 'Declined'}: {c.reply?.message}</span>
                    })()}
                    {st === 'lost' && r.meta?.lost_reason ? <span className="dt-sub">{r.meta.lost_reason}</span> : null}
                  </td>
                  <td>
                    {r.due_date ? <span className={od != null ? 'neg' : ''}>{dmy(r.due_date)}{od != null ? ` · ${od} day${od === 1 ? '' : 's'} late` : ''}</span> : <span className="muted">—</span>}
                    {r.meta?.next ? <span className="dt-sub">{r.meta.next}</span> : null}
                    {followLog(r).length ? (
                      <details className="follow-log">
                        <summary>History ({followLog(r).length}) · last: {followLog(r)[followLog(r).length - 1].outcome.slice(0, 50)}</summary>
                        <ol>
                          {[...followLog(r)].reverse().map((f, i) => (
                            <li key={i}><b>{dmy(f.at.slice(0, 10))}</b> {f.by ? `· ${f.by}` : ''} · {stageLabel(f.stage)} — {f.outcome}{f.next ? <span className="dt-sub">Next: {f.next}{f.next_date ? ` by ${dmy(f.next_date)}` : ''}</span> : null}</li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                    {loanApprovedNoOrder(r) ? <span className={`dt-sub${(daysSinceApproval(r, today) ?? 0) > 3 ? ' neg' : ''}`}>Loan approved{daysSinceApproval(r, today) != null ? ` ${daysSinceApproval(r, today)} days ago` : ''} — no order yet</span> : loanFirst(r) ? <span className="dt-sub">Loan submitted before order</span> : null}
                  </td>
                  <td>
                    {dmy(keyedOn(r))}{isStale(r) ? <span className="dt-sub neg">not contacted</span> : null}
                    <span className={`dt-sub${daysSince(lastTouched(r)) >= 7 && !['order', 'lost'].includes(st) ? ' neg' : ''}`}>updated {dmy(lastTouched(r))} · {completeness(r)}% details</span>
                  </td>
                  <td>
                    {isAdvisor && leadAdvisor(r) !== me ? null : (
                      <div className="lead-btns">
                        <LeadActions id={r.id} stage={st} followUp={r.due_date} next={r.meta?.next ?? null} rcoPending={rcoPending(r)}
                          stages={LEAD_STAGES2.map(s => ({ key: s.key, label: s.label }))} lostReasons={LOST_REASONS} rcoOptions={st === 'order' && !rcoPending(r) ? [] : rcoOptionsFor(r)} />
                        {st === 'order' || st === 'lost' || (sosByLead.get(r.id) && sosByLead.get(r.id)!.status !== 'answered') || user.role === 'executive' ? null : (
                          <LeadSos leadId={r.id} />
                        )}
                        {st === 'order' || st === 'lost' ? null : (
                          <LeadDeal id={r.id} deal={dealOf(r) as Record<string, string | null>} loanChecks={LOAN_CHECK.map(x => ({ key: x.key, label: x.label }))} timelines={TIMELINE.map(x => ({ key: x.key, label: x.label }))} objections={OBJECTIONS} />
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <TelegramLink current={myTg} botName="khookayhoon_jarvis_bot" />
    </>
  )
}
