// 🏷️ Stock — two sections:
//   ① "FDP <this month> Stock Support and Allocation": ready stock (any month) + in transit
//      + this month's FDP, sorted by model code. Owner/Manager tag bookings or transfers out.
//   ② "FDP <next month>": Toyota's next-month allocation, once its FDPDetails is in Drive.
// Everyone who can open this tab sees ALL stock; Advisors see the customer name on tagged
// stock only for their own bookings ("Tagged" otherwise). A car with no booking = FFS.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { fmtDate } from '@/lib/dealer/data'
import { getStockList, matches, OWN_OUTLET, type CarType, type OpenBooking, type StockCar } from '@/lib/dealer/stock-list'
import { getAdvisors } from '@/lib/advisors'
import Stat from '@/app/_components/Stat'
import ModelPills, { emptyCounts } from '@/app/_components/ModelPills'
import StockTagCell from '@/app/_components/StockTagCell'
import CarCheckCell from '@/app/_components/CarCheckCell'
import ManualCarForm from '@/app/_components/ManualCarForm'
import StockPlanCell from '@/app/_components/StockPlanCell'
import StockRolloverButton from '@/app/_components/StockRolloverButton'
import { dmy } from '@/lib/fmt-date'
import { groupOf, isModelGroup, MODEL_GROUPS, type ModelGroup } from '@/lib/model-defs'
import { getModelGroupMap } from '@/lib/models'
import { supabase } from '@/lib/supabase'
import StockRequestActions from '@/app/_components/StockRequestActions'
import { type VariantRow, getVariantClearance, isOutCar, isFfsCar, daysInStock as daysOf, AGED as AGED_DAYS, OLD } from '@/lib/dealer/stock-variants'

export const dynamic = 'force-dynamic'

const TYPES: CarType[] = ['STOCK', 'IN_TRANSIT', 'FDP']
const TYPE_LABEL: Record<string, string> = { STOCK: 'Ready stock', IN_TRANSIT: 'In transit', FDP: 'FDP', SWAP_IN: 'Swap in (no chassis yet)', MANUAL: 'Only in your sheet' }
const TYPE_PILL: Record<string, string> = { STOCK: 'paid', IN_TRANSIT: 'pending', FDP: 'open', SWAP_IN: 'pending', MANUAL: 'pending' }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const fmtYm = (m: string | null) => (m ? `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}` : '—')
const longYm = (m: string) => `${MONTH[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

// Type shown = the owner's FDP N sheet (FDP, CF-FDP, SWAP, D2D, CF-D2D) when the car is in it, else Toyota's.
const shownType = (c: StockCar) => c.plan_type ?? 'Not set'
const planPill = (t: string) => (/^CF/.test(t) ? 'paid' : /SWAP|D2D/.test(t) ? 'pending' : /^FDP$/.test(t) ? 'open' : TYPE_PILL[t === 'Ready stock' ? 'STOCK' : t === 'In transit' ? 'IN_TRANSIT' : 'FDP'] ?? '')

const isOut = isOutCar
const isFfs = isFfsCar
const AGED = AGED_DAYS
const daysInStock = (c: StockCar) => daysOf(c)
const isAged = (c: StockCar) => (daysInStock(c) ?? 0) > AGED
const onFloor = (c: StockCar) => c.type === 'STOCK'
// Quick filters (?f=)
const QUICK: Array<[string, string, (c: StockCar) => boolean]> = [
  ['ffs', 'FFS', isFfs],
  ['aged', `Aged > ${AGED} days`, isAged],
  ['nochassis', 'No chassis yet', c => !c.chassis],
  ['sheet', 'Pending transfer', c => c.type === 'MANUAL'],
  ['check', 'PDS / LSVM not done (under register)', c => !!c.check_alert],
]

function CarTable({ rows, canTag, canCheck, openBookings, outlets, allOutlets, short }: {
  rows: StockCar[]; canTag: boolean; canCheck: boolean; openBookings: OpenBooking[]
  outlets: { code: string; name: string | null }[]; allOutlets: { code: string; name: string | null }[]; short: (n: string | null) => string
}) {
  return (
    <table className="tbl stock-tbl stock-compact">
      <thead>
        <tr>
          <th>Type</th><th>Car</th><th>Colour</th><th>Seq #</th><th>Chassis</th><th>Days in stock</th><th>PDS / LSVM</th><th>Dates</th><th>RCO / Tag</th><th>Customer</th><th>SA</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(c => {
          const out = isOut(c)
          const options = canTag && !c.export_rco && !c.tag
            ? openBookings.filter(b => matches(c, b)).map(b => ({ rco_no: b.rco_no, label: `${b.rco_no} · ${b.customer_name ?? '—'} · ${short(b.advisor_name)} · ${fmtDate(b.rco_date)}` }))
            : []
          const days = daysInStock(c)
          return (
            <tr key={c.car_key} className={c.warning ? 'warnrow' : ''}>
              <td data-label="Type" className={c.plan_source ? '' : 'plan-missing'}>
                {canTag
                  ? <StockPlanCell carKey={c.car_key} outlets={allOutlets} defaultMonth={c.month} shown={c.plan_type} auto={c.plan_source === 'auto'} current={c.plan_type ? { type: c.plan_type.replace(/^CF-/, ''), from: c.from_code, month: c.plan_month } : null} manualKey={c.manual_key ?? null} />
                  : c.plan_source ? <span className={`pill ${planPill(shownType(c))}`} title={`Toyota: ${TYPE_LABEL[c.type]}${c.plan_source === 'kkh' ? ' · set in KKH OS' : ''}`}>{shownType(c)}</span>
                  : <span className="muted" title={`New — Toyota: ${TYPE_LABEL[c.type]}`}>Not set</span>}
                <span className="dt-sub">{fmtYm(c.plan_month ?? c.month)} · from <span className={c.from_code && c.from_code !== OWN_OUTLET ? 'from-other' : ''} title={c.from_name ?? ''}>{c.from_code ?? '—'}</span></span>
              </td>
              <td data-label="Car">
                {c.group === 'Unknown' && !c.model_code
                  ? <span className="warn-txt">Model code missing in FDP N sheet</span>
                  : <><b>{c.group}</b><span className="dt-sub">{c.model_code ?? '—'}</span></>}
              </td>
              <td data-label="Colour">{c.colour ?? '—'}{c.opt_accy ? <span className="dt-sub">Accy {c.opt_accy}</span> : null}</td>
              <td data-label="Seq #">{c.seq ?? '—'}</td>
              <td data-label="Chassis">{c.chassis ?? <span className="muted">Not assigned yet</span>}</td>
              <td data-label="Days in stock">{days == null ? <span className="muted">—</span> : <span className={days > AGED ? 'neg' : ''}><b>{days}</b> days</span>}</td>
              <td data-label="PDS / LSVM">{out
                ? <span className="muted">—</span>
                : <CarCheckCell chassis={c.chassis ?? c.car_key} pds={c.pds} lsvm={c.lsvm} lsvmDue={(days ?? 0) > AGED} alert={c.check_alert} canEdit={canCheck} />}</td>
              <td data-label="Dates" className="dt-dates">
                {c.ap ? <span>AP {fmtDate(c.ap)}</span> : null}
                {c.di ? <span>DI {fmtDate(c.di)}</span> : null}
                {c.receipt ? <span>{c.type === 'STOCK' ? 'Received' : 'Receipt'} {fmtDate(c.receipt)}</span> : null}
                {!c.ap && !c.di && !c.receipt ? <span className="muted">—</span> : null}
              </td>
              <td data-label="RCO / Tag">
                {c.export_rco ? <span title="From Toyota's export">{c.export_rco}</span>
                  : canTag ? <StockTagCell carKey={c.car_key} options={options} outlets={outlets} current={c.tag ? { kind: c.tag.kind, rco_no: c.tag.rco_no, outlet: c.tag.outlet, note: c.tag.note } : null} />
                  : c.tag ? (c.tag.kind === 'order' ? <span className="pill pending">{c.tag.rco_no} · KKH</span> : <span className="pill rejected">{c.outlet_code} · {c.tag.kind === 'swap_out' ? 'Swap out' : 'D2D out'}</span>)
                  : <span className="muted">—</span>}
                {c.warning ? <span className="dt-sub warn-txt">⚠️ {c.warning}</span> : null}
              </td>
              {out ? <td data-label="Customer">-</td>
                : isFfs(c) ? <td data-label="Customer" className="ffs">FFS</td>
                : <td data-label="Customer">{c.customer ?? <span className="muted">Tagged</span>}</td>}
              <td data-label="SA">{out ? (c.outlet_name ?? c.outlet_code ?? '—') : c.rco ? short(c.sa) : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default async function Stock({ searchParams }: { searchParams: Promise<{ type?: string; tag?: string; model?: string; fdp?: string; f?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const sp = await searchParams
  const type = typeof sp.type === 'string' ? sp.type.slice(0, 20) : ''
  const tag = ['free', 'tagged', 'out'].includes(sp.tag ?? '') ? (sp.tag as string) : ''
  const model: ModelGroup | null = isModelGroup(sp.model) ? sp.model : null
  const tab: 'n' | 'n1' = sp.fdp === 'n1' ? 'n1' : 'n'
  const quick = QUICK.find(([k]) => k === sp.f)?.[0] ?? ''
  const canTag = user.role === 'owner' || user.role === 'manager'
  const canCheck = canTag || user.role === 'executive' // PDS / LSVM ticks

  const [{ cars: nCars, nextCars: n1Cars, openBookings, outlets, allOutlets, month, nextMonth, calendarMonth, needsRollover, swapIn, swapOut, sold, accounting: acc }, adv] = await Promise.all([getStockList(user), getAdvisors()])
  const groupMap = await getModelGroupMap()
  // Stock requests from SAs (LoU / cash proof attached + Request pressed).
  const variantOf = new Map(((await supabase.from('model_codes').select('model_code,variant')).data ?? []).map((r: any) => [String(r.model_code).toUpperCase(), r.variant]))
  const reqRows = user.role === 'advisor' ? [] : ((await supabase.from('records').select('id,status,meta,created_at').eq('category', 'stock_req').in('status', ['requested', 'hiewa'])).data ?? [])
  const variants = await getVariantClearance(tab === 'n' ? nCars : n1Cars, openBookings)
  const outletOpts = outlets.map(o => ({ code: o.outlet_code, name: o.outlet_name }))
  const allOutletOpts = allOutlets.map(o => ({ code: o.outlet_code, name: o.outlet_name }))
  const allCars = tab === 'n' ? nCars : n1Cars
  const modelCounts = emptyCounts()
  for (const c of allCars) modelCounts[c.group]++
  const cars = model ? allCars.filter(c => c.group === model) : allCars
  const count = (t: string) => cars.filter(c => c.type === t).length
  const typeOptions = [...new Set(allCars.map(shownType))].sort()
  const free = cars.filter(isFfs).length
  const out = cars.filter(isOut).length
  const rows = cars.filter(c => {
    if (type && shownType(c) !== type) return false
    if (tag === 'free' && !isFfs(c)) return false
    if (tag === 'tagged' && !c.rco) return false
    if (tag === 'out' && !isOut(c)) return false
    if (quick && !QUICK.find(([k]) => k === quick)![2](c)) return false
    return true
  })
  const short = (n: string | null) => (n ? adv.short(n) : '—')
  // Dropdowns for "Add a car not in Toyota's reports": model codes (Master Reference), colours seen in
  // Toyota's reports / bookings (and on which models), and open bookings that have no car yet.
  const formOpts = canTag ? await (async () => {
    const { data: mc } = await supabase.from('model_codes').select('model_code,model,variant').order('model_code')
    const models = (mc ?? []).map(m => ({ code: String(m.model_code), label: [m.model, m.variant].filter(Boolean).join(' ') }))
    const colourMap = new Map<string, Set<string>>()
    const addColour = (col: string | null, model: string | null) => { if (!col) return; const k = col.trim().toUpperCase(); if (!k) return; if (!colourMap.has(k)) colourMap.set(k, new Set()); if (model) colourMap.get(k)!.add(model) }
    for (const c of [...nCars, ...n1Cars]) addColour(c.colour, c.model_code)
    for (const b of openBookings) addColour(b.colour, b.model_code)
    const colours = [...colourMap].map(([code, ms]) => ({ code, models: [...ms] })).sort((a, b) => a.code.localeCompare(b.code))
    const bookings = openBookings.map(b => ({ rco_no: b.rco_no, model_code: b.model_code, colour: b.colour, customer: b.customer_name, sa: short(b.advisor_name), date: b.rco_date }))
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    return { models, colours, bookings }
  })() : null
  const cur = longYm(month), nxt = longYm(nextMonth)
  const href = (t: 'n' | 'n1', extra: Record<string, string | null> = {}) => {
    const q = new URLSearchParams()
    if (t === 'n1') q.set('fdp', 'n1')
    if (model) q.set('model', model)
    if (type) q.set('type', type)
    if (tag) q.set('tag', tag)
    if (quick) q.set('f', quick)
    for (const [k, v] of Object.entries(extra)) { if (v == null) q.delete(k); else q.set(k, v) }
    const qs = q.toString()
    return `/stock${qs ? `?${qs}` : ''}`
  }

  return (
    <>
      <h1 className="ph">Stock 🏷️</h1>
      <p className="cap">Ready stock, cars on the way and FDP allocation — sorted by model code. A car with no booking is FFS.</p>

      {needsRollover ? (
        <div className="banner warn rollover">
          <b>📅 It's {longYm(calendarMonth)} — update all stock before starting the {longYm(calendarMonth)} list.</b>
          <ol>
            <li>Put the latest Toyota exports and your FDP N sheet in the Drive folder, then press Sync now.</li>
            <li>Check every {cur} car is accounted for below: in stock, Swap/D2D out, or Registered/Invoiced.</li>
            <li>Then start the {longYm(calendarMonth)} list: {cur}'s remaining SWAP / D2D / FDP cars become <b>CF-</b>, and the {nxt} FDP joins as N month.</li>
          </ol>
          {canTag ? <StockRolloverButton label={longYm(calendarMonth)} /> : <span className="dt-sub">An Owner or Manager starts the new month.</span>}
        </div>
      ) : null}

      <nav className="stock-tabs" aria-label="FDP month">
        <Link href={href('n')} className={tab === 'n' ? 'on' : ''} aria-current={tab === 'n' ? 'page' : undefined}>
          N month <span>{fmtYm(month)} · {nCars.length} cars</span>
        </Link>
        <Link href={href('n1')} className={tab === 'n1' ? 'on' : ''} aria-current={tab === 'n1' ? 'page' : undefined}>
          N+1 month <span>{fmtYm(nextMonth)} · {n1Cars.length ? `${n1Cars.length} cars` : 'not received'}</span>
        </Link>
      </nav>

      {reqRows.length ? (() => {
        const allList = [...nCars, ...n1Cars]
        const carRco = new Set(allList.map(c => c.rco).filter(Boolean) as string[])
        const open = reqRows.filter((r: any) => !carRco.has(String(r.meta?.rco_no)))
        if (!open.length) return null
        const canAct = user.role === 'owner' || user.role === 'manager'
        return (
          <div className="tss-page">
            <p className="rowlabel">📥 Stock requests · {open.filter((r: any) => r.status === 'requested').length} waiting{open.some((r: any) => r.status === 'hiewa') ? ` · ${open.filter((r: any) => r.status === 'hiewa').length} requested from Hiewa` : ''}</p>
            <section className="lb-card model-card req-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">REQUESTS</span></div>
                <span className="lb-title">LoU / cash proof attached · tag a matching car or request from Hiewa</span>
              </header>
              <table className="tbl age-grid req-tbl">
                <thead><tr><th>Booking</th><th>Car wanted</th><th>LoU / cash</th><th>Requested</th><th>Action</th></tr></thead>
                <tbody>
                  {open.sort((a: any, b: any) => String(a.meta?.requested_at).localeCompare(String(b.meta?.requested_at))).map((r: any) => {
                    const m = r.meta ?? {}
                    const want = { model_code: m.model_code, colour: m.colour, opt_accy: m.accy } as any
                    const cands = allList.filter(c => isFfs(c) && !c.export_rco && !c.tag && matches(c, want))
                      .map(c => ({ carKey: c.car_key, label: `${c.chassis ?? 'Seq ' + (c.seq ?? '?')} · ${TYPE_LABEL[c.type] ?? c.type}${daysInStock(c) != null ? ` · ${daysInStock(c)}d` : ''}` }))
                    // The car as Hiewa writes it: variant without spaces + colour (+ accy), e.g. "CrossV 089".
                    const carText = [String(variantOf.get(String(m.model_code ?? '').toUpperCase()) ?? m.model_code ?? '').replace(/\s+/g, ''), m.colour, m.accy].filter(Boolean).join(' ')
                    return (
                      <tr key={r.id}>
                        <td><b>{m.customer ?? '—'}</b><span className="dt-sub">{m.rco_no} · {short(m.advisor_name)}</span></td>
                        <td>{m.model_code ?? '—'}<span className="dt-sub">Colour {m.colour ?? '—'}{m.accy ? ` · Accy ${m.accy}` : ''}</span></td>
                        <td>{m.finance === 'CASH BUYER' ? 'Cash buyer' : `LoU · ${m.finance}`}{m.lou_id ? <a className="dt-sub" href={`/lou/view/${m.lou_id}`}>📄 {m.file_name}</a> : null}</td>
                        <td>{dmy(String(m.requested_at ?? r.created_at).slice(0, 10))}<span className="dt-sub">by {m.requested_by ?? '—'}</span>{m.hiewa_at ? <span className="dt-sub">Hiewa: {dmy(String(m.hiewa_at).slice(0, 10))}</span> : null}</td>
                        <td>{canAct ? <StockRequestActions rcoNo={m.rco_no} candidates={cands} carText={carText} fileHref={m.lou_id ? `/lou/view/${m.lou_id}` : null} fileName={m.file_name ?? null} hiewa={r.status === 'hiewa'} /> : <span className="dt-sub">{cands.length ? `${cands.length} matching free car(s)` : 'No matching free car'}</span>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          </div>
        )
      })() : null}

      {(() => {
        const ready = cars.filter(onFloor)
        const transit = cars.filter(c => c.type === 'IN_TRANSIT')
        const fdp = cars.filter(c => c.type !== 'STOCK' && c.type !== 'IN_TRANSIT' && c.type !== 'MANUAL') // pending transfers have their own box
        const ffs = cars.filter(isFfs)
        const ffsFloor = ffs.filter(onFloor)
        const agedFfs = ffsFloor.filter(isAged).length
        const pending = cars.filter(c => c.type === 'MANUAL')
        // FFS + tagged + marked D2D/swap out = the total (an out-marked car has no booking but isn't for sale).
        const split = (list: StockCar[]) => {
          const out = list.filter(c => !c.rco && isOutCar(c)).length
          return `${list.filter(isFfs).length} FFS · ${list.filter(c => !!c.rco).length} tagged${out ? ` · ${out} D2D/swap out` : ''}`
        }
        return (
          <div className="tss-page">
            <div className="tss-kpis order-kpis">
              <Link href={href(tab, { tag: null, type: null, f: null })} className="tk tk-link">
                <p className="tk-l">Ready stock · In transit</p>
                <p className="tk-v">{ready.length}<small> + {transit.length}</small></p>
                <p className="tk-s"><b>Ready {ready.length}</b>: {split(ready)}</p>
                <p className="tk-s"><b>In transit {transit.length}</b>: {split(transit)}</p>
              </Link>
              <Link href={href(tab, { f: 'nochassis' })} className="tk tk-link">
                <p className="tk-l">{tab === 'n' ? `Pending Allocation ${fmtYm(month)}` : `Pending Allocation ${fmtYm(nextMonth)}`}</p>
                <p className="tk-v">{fdp.length}</p>
                <p className="tk-s">{fdp.filter(c => !c.chassis).length} with no chassis yet · {fdp.filter(isFfs).length} FFS</p>
              </Link>
              <Link href={href(tab, { f: 'ffs' })} className={`tk tk-link${agedFfs > 0 ? ' tk-below' : ''}`}>
                <p className="tk-l">FFS</p>
                <p className="tk-v">{ffs.length}</p>
                <p className="tk-s">{ffsFloor.length} on the floor · {ffs.length - ffsFloor.length} coming{agedFfs ? <> · <span className="neg">{agedFfs} aged &gt; {AGED} days</span></> : null}</p>
              </Link>
              <div className="tk">
                <p className="tk-l">Swap / D2D</p>
                <p className="tk-v">{swapIn.length} in · {swapOut.length} out</p>
                <p className="tk-s">{cur} — lists below</p>
              </div>
              <Link href={href(tab, { f: 'sheet' })} className={`tk tk-link${pending.length ? ' tk-below' : ''}`}>
                <p className="tk-l">Pending transfer / missing</p>
                <p className="tk-v">{pending.length}</p>
                <p className="tk-s">{pending.length ? `${pending.filter(c => c.pending_transfer).length} pending transfer from another outlet (Seq# only) · ${pending.filter(c => !c.pending_transfer).length} missing from Toyota reports` : 'no cars waiting for a transfer'}</p>
              </Link>
            </div>

            <p className="rowlabel">Stock by model · click a model to show its cars</p>
            <section className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs" role="tablist" aria-label="Stock by model">
                <span className="on lb-tab-static">BY MODEL</span>
              </div>
              <span className="lb-title">Stock by model · {tab === 'n' ? cur : nxt}</span>
            </header>
            <table className="tbl age-grid stock-model">
              <thead>
                <tr className="grp">
                  <th />
                  <th colSpan={3} className="grp-h">Where is the car?</th>
                  <th className="grp-total" />
                  <th colSpan={5} className="grp-h grp-split">Who is it for?</th>
                </tr>
                <tr><th>Model</th><th>Ready</th><th>In transit</th><th>Pending Allocation</th><th className="grp-total">Total</th><th className="grp-split">FFS</th><th>Tagged</th><th>Orders waiting</th><th>Short / Extra</th><th>Oldest free car</th></tr>
              </thead>
              <tbody>
                {(() => {
                  const groups = [...MODEL_GROUPS.filter(g => g !== 'Others'), 'Others' as const, ...(allCars.some(c => c.group === 'Unknown') ? ['Unknown' as const] : [])]
                  const waitingOf = (g: string | null) => openBookings.filter(b => g == null || groupOf(groupMap, b.model_code) === g).length
                  const line = (g: string | null, list: StockCar[]) => {
                    const ffsN = list.filter(isFfs).length
                    const wait = g === 'Unknown' ? 0 : waitingOf(g)
                    const gap = ffsN - wait
                    const oldest = list.filter(c => isFfs(c)).map(c => daysInStock(c)).filter((d): d is number => d != null).sort((x, y) => y - x)[0] ?? null
                    const n = (k: (c: StockCar) => boolean) => list.filter(k).length
                    const cell = (v: number) => (v ? v : <span className="muted">—</span>)
                    const isTotal = g == null
                    return (
                      <tr key={g ?? 'total'} className={isTotal ? 'age-total' : ''}>
                        <td data-label="Model">{isTotal ? <b>Total</b> : <Link href={href(tab, { model: g === 'Unknown' ? null : g })} className="mb-link"><b>{g === 'Unknown' ? 'Model code missing' : g}</b></Link>}</td>
                        <td data-label="Ready">{cell(n(onFloor))}</td>
                        <td data-label="In transit">{cell(n(c => c.type === 'IN_TRANSIT'))}</td>
                        <td data-label="Pending Allocation">{cell(n(c => c.type !== 'STOCK' && c.type !== 'IN_TRANSIT'))}</td>
                        <td data-label="Total" className="grp-total"><b>{list.length}</b></td>
                        <td data-label="FFS" className="grp-split">{cell(ffsN)}</td>
                        <td data-label="Tagged">{cell(n(c => !!c.rco))}</td>
                        <td data-label="Orders waiting">{cell(wait)}</td>
                        <td data-label="Short / Extra">
                          {isTotal ? (() => {
                            // Total: shortages and extras per model, not netted against each other.
                            let sh = 0, ex = 0
                            for (const gg of groups) {
                              if (gg === 'Unknown') continue
                              const d = allCars.filter(c => c.group === gg && isFfs(c)).length - waitingOf(gg)
                              if (d < 0) sh -= d; else ex += d
                            }
                            return <>{sh ? <b className="neg">short {sh}</b> : null}{sh && ex ? ' · ' : ''}{ex ? <span>+{ex} extra</span> : null}</>
                          })() : gap < 0 ? <b className="neg">short {-gap}</b> : gap > 0 ? <span>+{gap} extra</span> : <span className="muted">even</span>}
                        </td>
                        <td data-label="Oldest free car">{oldest == null ? <span className="muted">—</span> : <span className={oldest > AGED ? 'neg' : ''}>{oldest} days</span>}</td>
                      </tr>
                    )
                  }
                  return <>{groups.map(g => line(g, allCars.filter(c => c.group === g)))}{line(null, allCars)}</>
                })()}
              </tbody>
            </table>
            <p className="lb-note model-note">Ready + In transit + Pending Allocation = Total = FFS + Tagged (each car counted once on each side). Orders waiting = open orders with no car linked yet. Short / Extra = FFS minus orders waiting — colour and accessories may still differ.</p>
            </section>

            {(() => {
              const rows = variants
              const paceOf = (v: VariantRow) => v.pace
              const clearDays = (v: VariantRow) => v.days
              const lowSales = (v: VariantRow) => v.lowSales
              const action = (v: VariantRow) => v.action
              const cell = (n: number) => (n ? n : <span className="muted">—</span>)
              return (
                <>
                  <p className="rowlabel">Stock by variant · free cars (FFS), slowest to clear first</p>
                  <section className="lb-card model-card">
                    <header className="lb-head">
                      <div className="lb-tabs"><span className="on lb-tab-static">BY VARIANT</span></div>
                      <span className="lb-title">Aging &amp; days to clear · {tab === 'n' ? cur : nxt}</span>
                    </header>
                    <table className="tbl age-grid stock-model variant-tbl">
                      <thead><tr>
                        <th>Variant</th><th>Free units</th><th>On the floor</th><th>Aged &gt; {AGED} days</th><th>Oldest</th>
                        <th className="grp-split">Sold: last 30 · 31–60 · 61–90 days</th><th>Adjusted pace</th><th>Days to clear</th><th>What to do</th>
                      </tr></thead>
                      <tbody>
                        {rows.map(v => {
                          const d = clearDays(v)
                          const a = action(v)
                          return (
                            <tr key={v.code}>
                              <td data-label="Variant"><b>{v.group}</b><span className="dt-sub">{v.code}</span></td>
                              <td data-label="Free units"><b>{v.ffs}</b></td>
                              <td data-label="On the floor">{cell(v.floor)}</td>
                              <td data-label={`Aged > ${AGED} days`}>{v.aged ? <b className="neg">{v.aged}</b> : <span className="muted">—</span>}</td>
                              <td data-label="Oldest">{v.oldest == null ? <span className="muted">not arrived</span> : <span className={v.oldest > AGED ? 'neg' : ''}>{v.oldest} days</span>}</td>
                              <td data-label="Sold: last 30 · 31–60 · 61–90 days" className="grp-split">{v.win[0]} · {v.win[1]} · {v.win[2]}{v.sold !== v.soldExact ? <span className="dt-sub">incl. earlier version ({v.soldExact} this code)</span> : null}</td>
                              <td data-label="Adjusted pace">{Math.round(paceOf(v) * 10) / 10}<span className="dt-sub">cars / month</span></td>
                              <td data-label="Days to clear">
                                {d == null ? <b className="neg">no sales</b> : d > OLD ? <b className="neg">180+ days</b> : <span className={d > 90 ? 'neg' : ''}><b>{d}</b> days</span>}
                                {lowSales(v) ? <span className="dt-sub neg">low sales — check manually</span> : null}
                              </td>
                              <td data-label="What to do" className={`variant-act${a.bad ? ' neg' : ''}`}>{a.text}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    <p className="lb-note model-note">Free units = FFS cars of this variant (ready, in transit and pending allocation). Oldest = days since Toyota’s receipt date (ready stock only). Adjusted pace = 0.6 × registered last 30 days + 0.3 × days 31–60 + 0.1 × days 61–90; earlier versions of the same variant count (e.g. Yaris …2D → …2F). Days to clear = free units ÷ adjusted pace × 30 (over 180 shows “180+”). Fewer than 3 registrations in 90 days = low sales, check manually. Any free car over 180 days is always flagged. Orders waiting are not counted. Suggested actions follow simple rules — your call.</p>
                  </section>
                </>
              )
            })()}
          </div>
        )
      })()}

      <ModelPills path="/stock" counts={modelCounts} active={model} params={{ type, tag, ...(tab === 'n1' ? { fdp: 'n1' } : {}) }} />

      <form className="dt-filter" method="get">
        {tab === 'n1' ? <input type="hidden" name="fdp" value="n1" /> : null}
        {model ? <input type="hidden" name="model" value={model} /> : null}
        <label htmlFor="stock-type" className="sr">Stock type</label>
        <select id="stock-type" name="type" defaultValue={type}>
          <option value="">All types</option>
          {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <label htmlFor="stock-tag" className="sr">FFS or tagged</label>
        <select id="stock-tag" name="tag" defaultValue={tag}>
          <option value="">FFS, tagged &amp; out</option>
          <option value="free">FFS (free stock)</option>
          <option value="tagged">Tagged to a booking</option>
          <option value="out">Transfer out</option>
        </select>
        <button type="submit" className="btn">Filter</button>
        {type || tag || model || quick ? <Link href={href(tab).split('?')[0] + (tab === 'n1' ? '?fdp=n1' : '')} className="btn ghost">Clear</Link> : null}
      </form>
      <div className="quick-f" role="group" aria-label="Quick filters">
        <span className="cap">Show only:</span>
        {QUICK.map(([k, label, test]) => (
          <Link key={k} href={href(tab, { f: quick === k ? null : k })} className={`qf${quick === k ? ' on' : ''}`}>{label} <b>{cars.filter(test).length}</b></Link>
        ))}
      </div>

      <h2 className="stock-h">{tab === 'n' ? `N month FDP — ${cur}` : `N+1 month FDP — ${nxt}`}</h2>
      {canTag ? <div style={{ margin: '4px 0 10px' }}><ManualCarForm outlets={allOutletOpts} defaultMonth={tab === 'n' ? month : nextMonth} models={formOpts?.models ?? []} colours={formOpts?.colours ?? []} bookings={formOpts?.bookings ?? []} /></div> : null}
      {allCars.length === 0 ? (
        <div className="empty">{tab === 'n'
          ? 'No stock yet — it’ll appear here after the first sync from Drive.'
          : `Not received yet — when Toyota sends the ${nxt} FDP, put the FDPDetails file in the Drive folder and press Sync now.`}</div>
      ) : rows.length === 0 ? (
        <div className="empty">No cars match that filter. <Link href={href(tab)}>Show all</Link></div>
      ) : (
        <>
          <p className="rowlabel">{rows.length === cars.length ? `${rows.length} cars` : `${rows.length} of ${cars.length} cars`}</p>
          <CarTable rows={rows} canTag={canTag} canCheck={canCheck} openBookings={openBookings} outlets={outletOpts} allOutlets={allOutletOpts} short={short} />
        </>
      )}

      {tab === 'n' ? (<>
        <p className="acct acct-box">
          <b>Type / From — {cur}:</b> {acc.auto} from Toyota’s reports (FDP, or Swap when Toyota says “Swapped with”) · {acc.kkh} set in KKH OS · {acc.manual} added by hand (not in any Toyota report)
          {' '}· <span className="muted">Swap / D2D in must be set here — Toyota often shows a swapped car as a normal FDP, and never shows D2D.</span>
        </p>

        <details className="fold">
        <summary><b>Swap/D2D in · {swapIn.length} // Swap/D2D out · {swapOut.length}</b> — {cur}</summary>
        <div className="ledger-pair">
          <div>
            <p className="rowlabel">In · {swapIn.length}</p>
            {swapIn.length ? (
              <table className="tbl ledger-tbl">
                <thead><tr><th>Type</th><th>From</th><th>Seq #</th><th>Model Code</th><th>Colour</th><th>Chassis</th></tr></thead>
                <tbody>{swapIn.map(c => (
                  <tr key={c.car_key}>
                    <td data-label="Type"><span className="pill pending">{c.plan_type ?? 'Swap in'}</span></td>
                    <td data-label="From" title={c.from_name ?? ''}>{c.from_code ?? '—'}</td>
                    <td data-label="Seq #">{c.seq ?? '—'}</td>
                    <td data-label="Model Code">{c.model_code ?? '—'}</td>
                    <td data-label="Colour">{c.colour ?? '—'}</td>
                    <td data-label="Chassis">{c.chassis ?? <span className="muted">Not assigned yet</span>}</td>
                  </tr>))}</tbody>
              </table>
            ) : <p className="dt-none">No Swap/D2D in this month.</p>}
          </div>
          <div>
            <p className="rowlabel">Out · {swapOut.length}</p>
            {swapOut.length ? (
              <table className="tbl ledger-tbl">
                <thead><tr><th>Type</th><th>To</th><th>Seq #</th><th>Model Code</th><th>Colour</th><th>Source</th><th>Note</th>{canTag ? <th>Transfer cancelled?</th> : null}</tr></thead>
                <tbody>{swapOut.map(o => (
                  <tr key={o.key}>
                    <td data-label="Type"><span className="pill rejected">{o.kind}</span></td>
                    <td data-label="To">{o.to_code ?? '—'}{o.to_name ? <span className="dt-sub">{o.to_name}</span> : null}</td>
                    <td data-label="Seq #">{o.seq ?? '—'}</td>
                    <td data-label="Model Code">{o.model_code ?? '—'}</td>
                    <td data-label="Colour">{o.colour ?? '—'}</td>
                    <td data-label="Source">{o.source}</td>
                    <td data-label="Note">{o.note ?? '—'}</td>
                    {canTag ? <td data-label="Transfer cancelled?">{o.tag_key ? <StockTagCell carKey={o.tag_key} options={[]} outlets={outletOpts} current={{ kind: o.kind === 'D2D out' ? 'd2d_out' : 'swap_out', rco_no: null, outlet: o.to_code, note: o.note }} /> : <span className="muted">—</span>}</td> : null}
                  </tr>))}</tbody>
              </table>
            ) : <p className="dt-none">No Swap/D2D out this month.</p>}
          </div>
        </div>

        </details>

        {(() => {
          const regPrev = sold.filter(x => x.reg_date && x.reg_date < `${month}-01`).length
          return (
        <details className="fold">
        <summary><b>Left stock in {MON[Number(month.slice(5, 7)) - 1]} — invoiced {sold.length}</b>{regPrev ? ` (${regPrev} registered in ${MON[(Number(month.slice(5, 7)) + 10) % 12]})` : ''}</summary>
        {sold.length ? (
          <div className="tbl-scroll short">
            <table className="tbl stock-tbl">
              <thead><tr><th>Type</th><th>From</th><th>Model</th><th>Model Code</th><th>Chassis</th><th>Customer Name</th><th>SA</th><th>Registered</th><th>Invoiced</th></tr></thead>
              <tbody>{sold.map(x => (
                <tr key={x.chassis}>
                  <td data-label="Type">{x.plan_type ? <span className={`pill ${planPill(x.plan_type)}`}>{x.plan_type}</span> : <span className="muted">—</span>}</td>
                  <td data-label="From">{x.from_code ?? '—'}</td>
                  <td data-label="Model"><b>{x.group}</b></td>
                  <td data-label="Model Code">{x.model_code ?? '—'}</td>
                  <td data-label="Chassis">{x.chassis}</td>
                  <td data-label="Customer Name">{x.customer ?? <span className="muted">—</span>}</td>
                  <td data-label="SA">{short(x.advisor_name)}</td>
                  <td data-label="Registered">{dmy(x.reg_date)}</td>
                  <td data-label="Invoiced">{dmy(x.invoice_date)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        ) : <p className="dt-none">Nothing registered or invoiced yet this month.</p>}
        </details>
          )
        })()}
      </>) : null}
    </>
  )
}
