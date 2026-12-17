// 🚗 Sales — invoiced cars from the Toyota portal exports (synced from Drive).
// Advisors see only their own sales. No money columns (owner decision) — the
// bank-disbursement status shows whether the loan money has landed.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import {
  advisorUnlinked,
  DISBURSEMENT_LABEL,
  filterSales,
  fmtDate,
  fmtMonth,
  getSales,
  todayKL,
  type Disbursement,
} from '@/lib/dealer/data'
import Stat from '@/app/_components/Stat'
import ProofUpload from '@/app/_components/ProofUpload'
import { ProofLinks } from '@/app/_components/ProofReview'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import { getModelGroupMap } from '@/lib/models'
import { getAdvisors } from '@/lib/advisors'
import { groupOf, isModelGroup, type ModelGroup } from '@/lib/model-defs'
import { getSituation } from '@/lib/situation'
import { getForecastBoth } from '@/lib/firm-forecast'
import SalesSituation from '@/app/_components/SalesSituation'
import SaleBoard, { type SaleBoardEntry } from '@/app/_components/SaleBoard'
import { saCommitments } from '@/lib/sa'
import { supabase } from '@/lib/supabase'
import { getOrders } from '@/lib/dealer/data'
import { getStockList } from '@/lib/dealer/stock-list'
import OrderInputCell from '@/app/_components/OrderInputCell'

export const dynamic = 'force-dynamic'

const MAX_ROWS = 300
const PILL: Record<Disbursement, string> = { cash: '', before_cutoff: 'paid', received: 'paid', submitted: 'pending', awaiting: 'waiting' }

export default async function Sales({ searchParams }: { searchParams: Promise<{ q?: string; month?: string; model?: string; sa?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor', 'admin'])
  const sp = await searchParams
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 80) : ''
  // The list opens on this month; "all" shows every month.
  const monthParam = typeof sp.month === 'string' && (sp.month === 'all' || /^\d{4}-\d{2}$/.test(sp.month)) ? sp.month : null

  const unlinked = advisorUnlinked(user)
  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  // Month situation: management only (Owner, Manager, Executive).
  const showSituation = ['owner', 'manager', 'executive'].includes(user.role)
  const [all, , groupMap, adv, situation, commits, outletYear] = await Promise.all([
    getSales(user), Promise.resolve(null), getModelGroupMap(), getAdvisors(),
    showSituation ? getSituation().catch(e => { console.error('[KKH] situation:', e); return null }) : Promise.resolve(null),
    showSituation ? saCommitments().catch(e => { console.error('[KKH] Sales: commitments:', e?.message); return null }) : Promise.resolve(null),
    showSituation
      ? supabase.from('outlet_targets').select('*').eq('year', Number(todayKL().slice(0, 4))).then(r => (r.data ?? []) as any[], () => [] as any[])
      : Promise.resolve([] as any[]),
  ])

  const today = todayKL()
  const year = today.slice(0, 4)
  const thisMonth = today.slice(0, 7)
  // A sale counts in the month the car was REGISTERED (invoice date if not registered yet).
  const saleDate = (s: (typeof all)[number]) => s.reg_date ?? s.invoice_date ?? ''
  const month = monthParam === 'all' ? '' : monthParam ?? thisMonth
  const ytdRows = all.filter(s => saleDate(s).startsWith(year))
  // + cars with STM "JPJ Reg" = Y that aren't in the Sales Register yet (registered today; lib/jpj.ts).
  const jpjExtra = showSituation ? situation?.jpjToday ?? 0 : 0
  const ytd = ytdRows.length + jpjExtra
  const mtd = all.filter(s => saleDate(s).startsWith(thisMonth)).length
  const financed = all.filter(s => s.financed).length
  const awaiting = all.filter(s => s.disbursement === 'awaiting' || s.disbursement === 'submitted').length

  // Day of month (Malaysia time) for pace lines.
  const day = Number(today.slice(8, 10))
  const monthNo = Number(today.slice(5, 7))
  const daysInMonth = new Date(Date.UTC(Number(year), monthNo, 0)).getUTCDate()
  const monthLabel = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][monthNo - 1]

  const months = [...new Set(all.map(s => saleDate(s).slice(0, 7)).filter(Boolean))].sort().reverse()
  const saOpts = [...new Set(all.map(s => adv.short(s.advisor_name, s.advisor_code)))].filter(n => n && n !== '—').sort()
  const sa = typeof sp.sa === 'string' && saOpts.includes(sp.sa) ? sp.sa : null
  // Newest registration first (cars not registered yet use the invoice date).
  const filtered = filterSales(all, { q, month })
    .filter(s => !sa || adv.short(s.advisor_name, s.advisor_code) === sa)
    .sort((a, b) => saleDate(b).localeCompare(saleDate(a)))
    .map(s => ({ ...s, group: groupOf(groupMap, s.model_code) }))
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams()
    if (q) p.set('q', q)
    if (monthParam) p.set('month', monthParam)
    if (model) p.set('model', model)
    if (sa) p.set('sa', sa)
    for (const [k, v] of Object.entries(extra)) { if (v == null) p.delete(k); else p.set(k, v) }
    const t = p.toString()
    return t ? `/sales?${t}` : '/sales'
  }

  // ── Top boxes (management) ──
  const outletNow = outletYear.find(r => Number(r.month) === monthNo)
  const hiewaM = outletNow?.sales != null ? Number(outletNow.sales) : null
  const toyotaM = outletNow?.toyota_sales != null ? Number(outletNow.toyota_sales) : null
  const paceOf = (t: number | null) => (t != null ? Math.round((t * day) / daysInMonth) : null)
  const pctOf = (n: number, t: number | null) => (t ? Math.round((n / t) * 1000) / 10 : null)
  const hiewaYear = outletYear.reduce((n, r) => n + Number(r.sales || 0), 0) || null
  // Year pace = earlier months' targets + this month's target by days passed.
  const hiewaYearPace = hiewaYear != null
    ? Math.round(outletYear.filter(r => Number(r.month) < monthNo).reduce((n, r) => n + Number(r.sales || 0), 0) + (hiewaM ?? 0) * day / daysInMonth)
    : null
  const ytdFinanced = ytdRows.filter(s => s.financed).length

  // ── Target reg dates, leads and activities (agreed 16 Dec 2026) ──
  const forecastList = situation?.forecastList ?? []
  const tgtBy = new Map<string, string>()
  const leadBy = new Map<string, any>()
  const actBy = new Map<number, { name: string; cost: number | null }>()
  if (showSituation) {
    const rcos = forecastList.map(c => String(c.rco_no).toUpperCase())
    for (let i = 0; i < rcos.length; i += 200) {
      const { data } = await supabase.from('order_inputs').select('rco_no,tgt_reg_date').in('rco_no', rcos.slice(i, i + 200))
      for (const r of data ?? []) if (r.tgt_reg_date) tgtBy.set(String(r.rco_no).toUpperCase(), String(r.tgt_reg_date))
    }
    const [{ data: ls }, { data: as }] = await Promise.all([
      supabase.from('records').select('id,title,created_at,meta').eq('category', 'lead').not('meta->>rco_no', 'is', null),
      supabase.from('records').select('id,title,meta').eq('category', 'activity'),
    ])
    for (const l of ls ?? []) leadBy.set(String(l.meta?.rco_no).toUpperCase(), l)
    for (const a of as ?? []) actBy.set(a.id, { name: a.title, cost: a.meta?.cost != null ? Number(a.meta.cost) : null })
  }
  const tgtState = (rco: string) => { const t = tgtBy.get(rco.toUpperCase()); return !t ? 'none' : t.slice(0, 7) === thisMonth ? 'this' : t.slice(0, 7) > thisMonth ? 'later' : 'past' }
  const keyedKL = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)
  const saleLead = (s: { rco_no: string | null; rco_date?: string | null }) => {
    const l = s.rco_no ? leadBy.get(String(s.rco_no).toUpperCase()) : null
    if (!l) return { status: 'none' as const, lead: null, source: 'No lead' }
    const a = l.meta?.activity_id ? actBy.get(Number(l.meta.activity_id)) : null
    const source = a ? `Activity: ${a.name}` : String(l.meta?.source || 'Source not set')
    return { status: s.rco_date && keyedKL(l.created_at) > s.rco_date ? 'late' as const : 'ok' as const, lead: l, source, activityId: a ? Number(l.meta.activity_id) : null }
  }
  const regMtd = all.filter(s => (s.reg_date ?? '').startsWith(thisMonth))
  const fromLeads = regMtd.filter(s => saleLead(s as any).status === 'ok').length
  // Firm = owner's Tagged / Registered status on the Orders tab, or a target reg date this month (lib/firm-forecast).
  // Toyota vs Hiewa (own) forecast — Parked / Parking bookings counted per lib/firm-forecast.ts (owner, 17 Dec 2026).
  const both = showSituation ? await getForecastBoth(thisMonth, situation) : null
  const firmFc = both?.fc ?? null
  // Hiewa YTD: without Parked bookings, plus Parking bookings marked Registered this year.
  const ytdHiewa = both ? ytd - ytdRows.filter(s => both.park.isParkedIn(s.rco_no)).length + both.park.out.filter(p => p.registered_on?.startsWith(year)).length : ytd
  const fcThis = firmFc?.firm.length ?? 0
  const fcLater = firmFc?.later.length ?? 0
  const fcNone = firmFc?.unknown.length ?? 0
  const firmRco = new Set((firmFc?.firm ?? []).filter(f => f.why !== 'parked').map(f => f.rco_no.toUpperCase()))
  const unknownRco = new Set((firmFc?.unknown ?? []).map(f => f.rco_no.toUpperCase()))

  // ── SA sales board ──
  const comingBy = new Map<string, number>()
  const datedBy = new Map<string, number>()
  const noDateBy = new Map<string, number>()
  for (const c of situation?.forecastList ?? []) {
    const n = adv.short(c.advisor_name)
    comingBy.set(n, (comingBy.get(n) ?? 0) + 1)
    if (firmRco.has(c.rco_no.toUpperCase())) datedBy.set(n, (datedBy.get(n) ?? 0) + 1)
    if (unknownRco.has(c.rco_no.toUpperCase())) noDateBy.set(n, (noDateBy.get(n) ?? 0) + 1)
  }
  const board: SaleBoardEntry[] = (commits?.rows ?? [])
    .filter(r => r.short && r.short.toUpperCase() !== 'OFFICE' && (r.salesYtd > 0 || r.salesMtd > 0 || r.commitMtd != null || comingBy.has(r.short)))
    .map(r => {
      const coming = comingBy.get(r.short) ?? 0
      return {
        sa: r.short,
        href: qs({ sa: sa === r.short ? null : r.short }),
        month: { registered: r.salesMtd, coming, forecast: r.salesMtd + coming, commit: r.commitMtd, expected: r.expectedToday, dated: datedBy.get(r.short) ?? 0, noDate: noDateBy.get(r.short) ?? 0 },
        ytd: { registered: r.salesYtd, productivity: r.productivity, target: r.productivityTarget, pct: r.productivityPct, expected: r.ytdProdTarget, months: r.activeMonths },
      }
    })
  const modelCounts = emptyCounts()
  for (const s of filtered) modelCounts[s.group]++
  const rows = model ? filtered.filter(s => s.group === model) : filtered
  const shown = rows.slice(0, MAX_ROWS)
  const canUpload = can.uploadProof(user.role)

  return (
    <>
      <h1 className="ph">Sales 🚗</h1>
      <p className="cap">Cars sold (counted by <b>registration</b> date), the forecast for the month, and who sold them.</p>

      {unlinked ? (
        <div className="banner info">
          Your account isn’t linked to an advisor name yet — ask the Owner/Manager (Team &amp; Access).
        </div>
      ) : null}

      {showSituation ? (
        <div className="tss-page">
          {(() => {
            const tSold = both?.toyota.sold ?? situation?.sales ?? mtd
            const hSold = both?.hiewa.sold ?? tSold
            const fc = situation?.forecast ?? null
            const tPace = paceOf(toyotaM), hPace = paceOf(hiewaM)
            const tFirm = both?.toyota.firm ?? tSold
            const hFirm = both?.hiewa.firm ?? hSold
            const gapTxt = (firm: number, t: number | null) => (t == null ? '' : firm >= t ? `+${firm - t} above the ${t} target` : `${t - firm} short of the ${t} target`)
            const fcTxt = firmFc ? `${firmFc.tagged} Tagged + ${firmFc.registered} marked Registered + ${firmFc.dated} with a ${monthLabel} target reg date` : ''
            return (
              <div className="tss-kpis order-kpis">
                <div className={`tk${tPace != null && tSold < tPace ? ' tk-below' : ''}`}>
                  <p className="tk-l">MTD Sales vs Toyota Target</p>
                  <p className="tk-v">{tSold} / {toyotaM ?? '—'}{toyotaM ? <small> · {pctOf(tSold, toyotaM)}%</small> : null}</p>
                  <p className="tk-s">{toyotaM ? `${tPace} expected by today (day ${day} of ${daysInMonth})` : 'Toyota sales target not set yet — Targets & Commitments › Outlet › Toyota Sales'}</p>
                  {both?.toyota.parkedIn ? <p className="tk-s">incl. {both.toyota.parkedIn} Parked (other outlets’ bookings)</p> : null}
                </div>
                <div className={`tk${hPace != null && hSold < hPace ? ' tk-below' : ''}`}>
                  <p className="tk-l">MTD Sales vs Hiewa Target</p>
                  <p className="tk-v">{hSold} / {hiewaM ?? '—'}{hiewaM ? <small> · {pctOf(hSold, hiewaM)}%</small> : null}</p>
                  <p className="tk-s">{hiewaM ? `${hPace} expected by today (day ${day} of ${daysInMonth})` : 'No Hiewa sales target in the sheet'}</p>
                  {both && (both.hiewa.parkedIn || both.hiewa.parkOutReg) ? <p className="tk-s">{both.hiewa.parkedIn ? `excl. ${both.hiewa.parkedIn} Parked` : ''}{both.hiewa.parkedIn && both.hiewa.parkOutReg ? ' · ' : ''}{both.hiewa.parkOutReg ? `incl. ${both.hiewa.parkOutReg} Parking registered` : ''}</p> : null}
                  <p className={`tk-s${fromLeads < hSold ? ' neg' : ''}`}>{fromLeads} of {tSold} sales came through the lead process</p>
                </div>
                <div className={`tk${toyotaM != null && tFirm < toyotaM ? ' tk-below' : ''}`}>
                  <p className="tk-l">Forecast vs Toyota Target</p>
                  <p className="tk-v">{tFirm}<small> firm{toyotaM ? ` · ${pctOf(tFirm, toyotaM)}%` : ''}</small></p>
                  <p className="tk-s">{tSold} registered{situation?.jpjToday ? ` (incl. ${situation.jpjToday} JPJ Reg today)` : ''} + {both?.toyota.way ?? 0} on the way{firmFc?.parked ? ` (incl. ${firmFc.parked} Parked)` : ''} · {gapTxt(tFirm, toyotaM)}</p>
                  <p className="tk-s">{fcNone ? <span className="neg">{fcNone} car{fcNone === 1 ? '' : 's'} with no status or target reg date</span> : 'every car on the way has a status or date'} · up to {fc ?? '—'} if all {forecastList.length} on the way register</p>
                </div>
                <div className={`tk${hiewaM != null && hFirm < hiewaM ? ' tk-below' : ''}`}>
                  <p className="tk-l">Forecast vs Hiewa Target</p>
                  <p className="tk-v">{hFirm}<small> firm{hiewaM ? ` · ${pctOf(hFirm, hiewaM)}%` : ''}</small></p>
                  <p className="tk-s">{hSold} registered + {both?.hiewa.way ?? 0} on the way{both?.hiewa.parkOutWay ? ` (incl. ${both.hiewa.parkOutWay} Parking)` : ''} · {gapTxt(hFirm, hiewaM)}</p>
                  <p className="tk-s">On the way = {fcTxt}{fcLater ? ` · ${fcLater} later` : ''}</p>
                </div>
                <div className={`tk${hiewaYearPace != null && ytdHiewa < hiewaYearPace ? ' tk-below' : ''}`}>
                  <p className="tk-l">YTD Sales vs Hiewa Target</p>
                  <p className="tk-v">{ytdHiewa} / {hiewaYear ?? '—'}{hiewaYear ? <small> · {pctOf(ytdHiewa, hiewaYear)}%</small> : null}</p>
                  <p className="tk-s">{hiewaYearPace != null ? `${hiewaYearPace} expected by today · ` : ''}{ytdFinanced} financed · {ytd - ytdFinanced} cash</p>
                </div>
              </div>
            )
          })()}
        </div>
      ) : (
        <div className="grid">
          <Stat label={`Cars registered ${year}`} value={ytd} />
          <Stat label="This month" value={mtd} />
          <Stat label="Financed / Cash" value={`${financed} / ${all.length - financed}`} />
          <Stat label="Awaiting bank disbursement" value={awaiting} yes={awaiting > 0} />
        </div>
      )}

      {user.role === 'advisor' ? await (async () => {
        // Cars tagged to this SA's bookings (KKH OS tag, Toyota's export or STM match) — the SA keys in
        // the target registration date so management can plan the month (owner, 16 Dec 2026).
        const [orders, stock] = await Promise.all([getOrders(user), getStockList(user).catch(() => null)])
        const carBy = new Map<string, { chassis: string | null; seq: string | null; type: string }>()
        for (const c of [...(stock?.cars ?? []), ...(stock?.nextCars ?? [])]) if (c.rco) carBy.set(c.rco, { chassis: c.chassis, seq: c.seq, type: c.type })
        const tagged = orders
          .map(o => ({ o, car: carBy.get(o.rco_no.trim().toUpperCase()) ?? (o.matched_chassis ? { chassis: o.matched_chassis, seq: o.fdp_seq, type: 'STOCK' } : null) }))
          .filter(x => x.car)
        const missing = tagged.filter(x => !x.o.input.tgt_reg_date).length
        return (
          <div className="tss-page">
            <p className="rowlabel">🚗 Cars tagged to you · key in the target registration date{missing ? ` — ${missing} still to fill in` : ''}</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">TAGGED</span></div>
                <span className="lb-title">{tagged.length} car{tagged.length === 1 ? '' : 's'} with your customers’ names on them</span>
              </header>
              {tagged.length === 0 ? <p className="lb-note">No cars tagged to your bookings yet. Attach the LoU / cash proof on Orders and press “Request stock”.</p> : (
                <table className="tbl age-grid">
                  <thead><tr><th>Customer</th><th>Car</th><th>Where</th><th>Target registration date</th></tr></thead>
                  <tbody>
                    {tagged.map(({ o, car }) => (
                      <tr key={o.rco_no}>
                        <td><b>{o.customer_name ?? '—'}</b><span className="dt-sub">{o.rco_no}</span></td>
                        <td>{o.model_code ?? '—'}<span className="dt-sub">{car!.chassis ?? `Seq ${car!.seq ?? '?'}`} · colour {o.ext_colour ?? '—'}</span></td>
                        <td>{car!.type === 'STOCK' ? 'Ready stock' : car!.type === 'IN_TRANSIT' ? 'In transit' : 'Allocation (on the way)'}</td>
                        <td className={o.input.tgt_reg_date ? '' : 'neg'}><OrderInputCell rcoNo={o.rco_no} field="tgt_reg_date" value={o.input.tgt_reg_date} editable /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )
      })() : null}

      {situation ? <SalesSituation s={situation} shortName={n => (n ? adv.short(n) : '—')} /> : null}

      {showSituation && regMtd.length ? (() => {
        const bySrc = new Map<string, { n: number; ok: number; activityId: number | null }>()
        for (const s of regMtd) {
          const L = saleLead(s as any)
          const e = bySrc.get(L.source) ?? { n: 0, ok: 0, activityId: (L as any).activityId ?? null }
          e.n++; if (L.status === 'ok') e.ok++
          bySrc.set(L.source, e)
        }
        const rowsSrc = [...bySrc].sort((a, b) => (a[0] === 'No lead' ? 1 : b[0] === 'No lead' ? -1 : b[1].n - a[1].n))
        return (
          <div className="tss-page">
            <p className="rowlabel">Sales by source · which sources and activities brought this month’s registrations</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">BY SOURCE</span></div>
                <span className="lb-title">Registered in {monthLabel} · {regMtd.length} cars</span>
              </header>
              <table className="tbl age-grid">
                <thead><tr><th>Source</th><th>Cars registered</th><th>Lead first</th><th>Activity cost</th><th>Cost per sale</th></tr></thead>
                <tbody>
                  {rowsSrc.map(([src, e]) => {
                    const cost = e.activityId != null ? actBy.get(e.activityId)?.cost ?? null : null
                    return (
                      <tr key={src}>
                        <td><b className={src === 'No lead' ? 'neg' : ''}>{src}</b></td>
                        <td><b>{e.n}</b></td>
                        <td>{src === 'No lead' ? <span className="muted">—</span> : e.ok}</td>
                        <td>{cost != null ? `RM ${cost.toLocaleString('en-MY')}` : <span className="muted">—</span>}</td>
                        <td>{cost != null && e.n ? `RM ${Math.round(cost / e.n).toLocaleString('en-MY')}` : <span className="muted">—</span>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="lb-note model-note">Source comes from the lead linked to the order (RCO). “No lead” = the sale’s order has no lead — those customers were never keyed in as leads.</p>
            </section>
          </div>
        )
      })() : null}

      {showSituation && board.length ? (
        <div className="tss-page">
          <p className="rowlabel">SA sales · click a name to show their sales</p>
          <SaleBoard entries={board} monthLabel={monthLabel} active={sa} />
        </div>
      ) : null}

      <ModelPills path="/sales" counts={modelCounts} active={model} params={{ q, month: monthParam ?? '', sa: sa ?? '' }} />

      <form className="dt-filter" method="get" role="search">
        {model ? <input type="hidden" name="model" value={model} /> : null}
        <label htmlFor="sales-q" className="sr">Search sales</label>
        <input id="sales-q" name="q" type="search" defaultValue={q} placeholder="Model, customer, reg, chassis, advisor…" />
        <label htmlFor="sales-month" className="sr">Registration month</label>
        <select id="sales-month" name="month" defaultValue={month || 'all'} title="Registration month">
          <option value="all">All months</option>
          {months.map(m => <option key={m} value={m}>Registered {fmtMonth(m)}</option>)}
        </select>
        <label htmlFor="sales-sa" className="sr">Advisor</label>
        <select id="sales-sa" name="sa" defaultValue={sa ?? ''}>
          <option value="">All advisors</option>
          {saOpts.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <button type="submit" className="btn">Filter</button>
        {q || monthParam || model || sa ? <Link href="/sales" className="btn ghost">Clear</Link> : null}
      </form>

      {all.length === 0 ? (
        <div className="empty">
          {unlinked
            ? 'Once your account is linked to your advisor name, your sales will show here.'
            : 'No sales yet — they’ll appear here after the first sync from Drive.'}
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">No sales match that filter. <Link href={qs({ month: 'all', q: null, sa: null, model: null })}>Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">
            {month ? `Registered ${fmtMonth(month)}` : 'All months'}{sa ? ` · ${sa}` : ''} — {rows.length} car{rows.length === 1 ? '' : 's'}
            {month ? <> · <Link href={qs({ month: 'all' })}>show all months</Link></> : null}
            {rows.length > MAX_ROWS ? ` — showing the newest ${MAX_ROWS}; use the filter to narrow down` : ''}
          </p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Reg date</th>
                {showSituation ? <th>Lead / source</th> : null}
                <th>Invoice</th>
                <th>Model</th>
                <th>Colour</th>
                <th>Reg no</th>
                <th>Customer</th>
                <th>Advisor</th>
                <th>Loan / cash</th>
                <th>Proofs</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.chassis_no}>
                  <td data-label="Reg date">{s.reg_date ? fmtDate(s.reg_date) : <span className="muted">Not registered</span>}</td>
                  {showSituation ? (() => {
                    const L = saleLead(s as any)
                    return <td data-label="Lead / source">{L.status === 'none' ? <span className="neg">No lead</span> : <span className={L.status === 'late' ? 'neg' : 'pct-ok'}>{L.status === 'late' ? 'Keyed in late' : '✓ Lead first'}</span>}{L.status !== 'none' ? <span className="dt-sub">{L.source}</span> : null}</td>
                  })() : null}
                  <td data-label="Invoice">{s.invoice_no ?? '—'}<span className="dt-sub">{fmtDate(s.invoice_date)}</span></td>
                  <td data-label="Model">
                    <b>{s.group}</b> {s.model_code ?? '—'}
                    <span className="dt-sub">{s.chassis_no}</span>
                  </td>
                  <td data-label="Colour">{s.colour ?? '—'}</td>
                  <td data-label="Reg no">{s.reg_no ?? '—'}</td>
                  <td data-label="Customer">{s.customer_name ?? '—'}</td>
                  <td data-label="Advisor">{adv.short(s.advisor_name, s.advisor_code)}</td>
                  <td data-label="Loan / cash">{s.financed ? <Link href="/cash-in">{s.bank_code ?? 'Loan'}<span className="dt-sub">{DISBURSEMENT_LABEL[s.disbursement]}</span></Link> : 'Cash'}</td>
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
