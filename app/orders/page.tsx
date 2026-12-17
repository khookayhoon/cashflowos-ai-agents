// 📋 Orders — open bookings (RCOs) from the STM Outstanding export, split into
//   • MTD         — booked this month (Malaysia time)
//   • Outstanding — booked before this month and still not invoiced
// Advisors see only their own bookings. Aged bookings (> 90 days) are flagged red.
// Matched Chassis/Seq# + AP come from the Stock tab: once a car carries this RCO# (Toyota's
// export or a KKH OS tag), its chassis / FDP seq and AP date show here.
// Status (Pending / Tagged / Registered) is tagged by Owner/Manager; Order Type + Tgt Reg come from the SA.
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { advisorUnlinked, dateKL, fmtDate, getFinanceCodes, getOrders, getRegistrations, type OrderReg, type OrderRow } from '@/lib/dealer/data'
import LouUpload from '@/app/_components/LouUpload'
import RequestStock from '@/app/_components/RequestStock'
import CancelReasonCell from '@/app/_components/CancelReasonCell'
import { CANCEL_REASONS } from '@/lib/cancel-reasons'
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
import { getSituation } from '@/lib/situation'
import { modelSupply } from '@/lib/models'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import OrderBoard, { type OrderBoardEntry } from '@/app/_components/OrderBoard'
import { getParkedOut } from '@/lib/park'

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

// Quick filters above the bookings list (?f=)
const QUICK: Array<[string, string]> = [['aged', `Aged > ${AGED} days`], ['unmatched', 'Not matched'], ['nolou', 'No LoU'], ['nostatus', 'Status not set'], ['nolead', 'No lead'], ['late', 'Lead keyed in late'], ['loanrisk', 'Loan not approved']]

export default async function Orders({ searchParams }: { searchParams: Promise<{ model?: string; code?: string; sa?: string; f?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { model: m, code: codeParam, sa: saParam, f: quick } = await searchParams
  const model: ModelGroup | null = isModelGroup(m) ? m : null
  const unlinked = advisorUnlinked(user)
  const isAdvisor = user.role === 'advisor'
  // Status: Owner/Manager tag it. Order Type + Tgt Reg: the SA keys them in (Advisor view) — read-only here.
  const canTagStatus = user.role === 'owner' || user.role === 'manager'
  const [finances, reqRows] = await Promise.all([
    isAdvisor ? getFinanceCodes().catch(() => [] as string[]) : Promise.resolve([] as string[]),
    supabase.from('records').select('status,meta').eq('category', 'stock_req').then(r => r.data ?? []),
  ])
  const reqStatus = new Map<string, string>((reqRows as any[]).map(r => [String(r.meta?.rco_no), String(r.status)]))
  // Leads linked to orders (lead-first rule) + answered SOS cases (approved counter-offers).
  const [leadRows, sosRows] = await Promise.all([
    supabase.from('records').select('id,title,created_at,status,meta').eq('category', 'lead').not('meta->>rco_no', 'is', null).then(r => r.data ?? []),
    supabase.from('records').select('created_at,meta').eq('category', 'sos').eq('status', 'answered').then(r => r.data ?? []),
  ])
  const leadOf = new Map<string, any>((leadRows as any[]).map(l => [String(l.meta?.rco_no).toUpperCase(), l]))
  const keyedOnKL = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)
  const leadCheck = (o: OrderRow): { status: 'ok' | 'late' | 'none'; lead: any | null } => {
    const l = leadOf.get(o.rco_no.trim().toUpperCase())
    if (!l) return { status: 'none', lead: null }
    return { status: o.rco_date && keyedOnKL(l.created_at) > o.rco_date ? 'late' : 'ok', lead: l }
  }
  const sosFor = (leadId: number | undefined) => (sosRows as any[]).filter(c => Number(c.meta?.lead_id) === leadId && c.meta?.reply?.decision === 'counter').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null
  // Loan status: LoU attached → approved; else the lead's loan pre-check; cash deals don't need one.
  const loanOf = (o: OrderRow): { label: string; risk: boolean } => {
    const l = leadCheck(o).lead
    const deal = l?.meta?.deal ?? {}
    const cash = o.input.payment_type === 'cash' || o.lou?.finance === 'CASH BUYER' || deal.payment === 'cash'
    if (cash) return { label: 'Cash', risk: false }
    if (o.lou) return { label: `Loan approved (LoU ${o.lou.finance})`, risk: false }
    const lc = deal.loan_check as string | undefined
    const isLoan = o.input.payment_type === 'loan' || deal.payment === 'loan' || !!lc
    if (!isLoan) return { label: 'Payment type not set', risk: false }
    if (lc === 'approved') return { label: `Loan approved${deal.bank ? ` (${deal.bank})` : ''} — LoU not attached`, risk: false }
    return { label: lc === 'submitted' ? `Loan submitted${deal.bank ? ` (${deal.bank})` : ''}` : lc === 'rejected' ? 'Loan rejected' : 'Loan not checked yet', risk: true }
  }
  const [all, groupMap, adv, stockList] = await Promise.all([
    getOrders(user),
    getModelGroupMap(),
    getAdvisors(),
    getStockList(user).catch(e => {
      console.warn('[KKH] Orders: could not read stock list:', e?.message)
      return null
    }),
  ])
  // Parking bookings that have left our STM (lib/park.ts) — still need "Registered" from the Owner / Manager.
  const openRco = new Set(all.map(o => o.rco_no.trim().toUpperCase()))
  const parkedGone = isAdvisor ? [] : (await getParkedOut().catch(() => [])).filter(p => !p.registered_on && !openRco.has(p.rco_no.toUpperCase()))
  // Month situation (booked / converted / cancelled / order target) + supply per model code.
  const [situation, supply] = isAdvisor
    ? [null, null]
    : await Promise.all([
        getSituation().catch(e => { console.warn('[KKH] Orders: situation:', e?.message); return null }),
        modelSupply().catch(e => { console.warn('[KKH] Orders: supply:', e?.message); return null }),
      ])
  const codeSupply = new Map<string, { waiting: number; free: number; incoming: number }>()
  for (const g of Object.values(supply ?? {})) for (const c of g.codes) codeSupply.set(c.code, c)
  const now = new Date(Date.now() + 8 * 3600_000)
  const day = now.getUTCDate()
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate()
  const commits = isAdvisor
    ? null
    : await saCommitments().catch(e => {
        console.warn('[KKH] Orders: could not read SA commitments:', e?.message)
        return null
      })

  // Toyota's monthly order target for the outlet (Targets & Commitments › Outlet, "Toyota Order" column).
  // select('*') so the page still works before that column exists.
  const toyotaOrderTarget: number | null = isAdvisor
    ? null
    : await supabase.from('outlet_targets').select('*').eq('year', now.getUTCFullYear()).eq('month', now.getUTCMonth() + 1).maybeSingle()
        .then(r => { const v = (r.data as any)?.toyota_orders; return v == null ? null : Number(v) }, () => null)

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
  // Orders cancelled this month (dropped out of STM without a sale) + the SA's reason.
  const nextMonthStart = (() => { const [yy, mm] = monthStart.slice(0, 7).split('-').map(Number); return mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01` })()
  const [cancelRows, reasonRows] = await Promise.all([
    supabase.from('dealer_orders').select('rco_no,rco_date,closed_at,customer_name,advisor_name,model_code').eq('closed_reason', 'cancelled').gte('closed_at', monthStart).lt('closed_at', nextMonthStart).then(r => r.data ?? []),
    supabase.from('records').select('meta').eq('category', 'cancel_reason').then(r => r.data ?? []),
  ])
  const reasonOf = new Map<string, any>((reasonRows as any[]).map(r => [String(r.meta?.rco_no), r.meta]))
  const cancels = (cancelRows as any[]).filter(c => !isAdvisor || adv.short(c.advisor_name) === adv.short(user.advisor_name))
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
  const quickTest = (o: (typeof rows)[number]) => {
    if (quick === 'aged') return (o.aging ?? 0) > AGED
    if (quick === 'unmatched') return !carOf(o)
    if (quick === 'nolou') return !o.lou && o.input.payment_type !== 'cash'
    if (quick === 'nostatus') return !o.input.order_status
    if (quick === 'nolead') return leadCheck(o).status === 'none'
    if (quick === 'late') return leadCheck(o).status === 'late'
    if (quick === 'loanrisk') return loanOf(o).risk
    return true
  }
  const quickCount = (k: string) => byDate.filter(o => (!code || (o.model_code ?? '—') === code) && (!sa || adv.short(o.advisor_name) === sa)).filter(o => {
    if (k === 'aged') return (o.aging ?? 0) > AGED
    if (k === 'unmatched') return !carOf(o)
    if (k === 'nolou') return !o.lou && o.input.payment_type !== 'cash'
    if (k === 'nolead') return leadCheck(o).status === 'none'
    if (k === 'late') return leadCheck(o).status === 'late'
    if (k === 'loanrisk') return loanOf(o).risk
    return !o.input.order_status
  }).length
  const listed = byDate.filter(o => (!code || (o.model_code ?? '—') === code) && (!sa || adv.short(o.advisor_name) === sa) && quickTest(o))
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams()
    if (model) p.set('model', model)
    if (code) p.set('code', code)
    if (sa) p.set('sa', sa)
    if (quick) p.set('f', quick)
    for (const [k, v] of Object.entries(extra)) { if (v == null) p.delete(k); else p.set(k, v) }
    const q = p.toString()
    return q ? `/orders?${q}` : '/orders'
  }

  // Aging by model (all open bookings): 0–30 · 31–60 · 61–90 · 90+ days.
  const BUCKETS: Array<[string, (d: number) => boolean]> = [['0–30', d => d <= 30], ['31–60', d => d > 30 && d <= 60], ['61–90', d => d > 60 && d <= 90], ['90+', d => d > 90]]
  const ageGroups = [...new Set([...Object.keys(counts), ...withGroup.map(o => o.group)])]
    .filter(g => g !== 'Others' && (g !== 'Unknown' || withGroup.some(o => o.group === g)))
    .sort((a, b) => withGroup.filter(o => o.group === b).length - withGroup.filter(o => o.group === a).length || a.localeCompare(b))
    .concat('Others') // Others always last, then the Total row
  const ageCell = (g: string, f: (d: number) => boolean) => withGroup.filter(o => o.group === g && f(o.aging ?? 0)).length

  // SA bookings board: this month (booked = still open + converted + cancelled) and the open book.
  const [convRows, cancRows] = isAdvisor
    ? [[], []]
    : await Promise.all([
        supabase.from('dealer_sales').select('advisor_name,advisor_code,model_code').gte('rco_date', monthStart).then(r => r.data ?? []),
        supabase.from('dealer_orders').select('advisor_name,model_code').eq('closed_reason', 'cancelled').gte('rco_date', monthStart).then(r => r.data ?? []),
      ])
  const inModel = (code: string | null) => !model || groupOf(groupMap, code) === model
  const boardSas = [...new Set([...(commits?.rows ?? []).map(r => r.short), ...rows.map(o => adv.short(o.advisor_name))])].filter(n => n && n !== '—' && n.toUpperCase() !== 'OFFICE')
  const board: OrderBoardEntry[] = boardSas.map(n => {
    const mine = rows.filter(o => adv.short(o.advisor_name) === n)
    const openMtd = mine.filter(isMtd).length
    // Order = Open + Tagged + Converted + Cancelled. Tagged = still open but matched to a chassis no. or
    // an FDP Seq#; Open = still open and not tagged yet.
    const taggedMtd = mine.filter(o => isMtd(o) && !!carOf(o)).length
    const converted = (convRows as any[]).filter(r => inModel(r.model_code) && adv.short(r.advisor_name, r.advisor_code) === n).length
    const cancelled = (cancRows as any[]).filter(r => inModel(r.model_code) && adv.short(r.advisor_name) === n).length
    const commit = model ? null : (commits?.rows.find(r => r.short === n)?.orderCommitMtd ?? null)
    // Open book = outstanding orders only (signed before this month, still not sold) — same as the Outstanding Orders box.
    const old = mine.filter(o => !isMtd(o))
    return {
      sa: n,
      href: qs({ sa: sa === n ? null : n }),
      month: { booked: openMtd + converted + cancelled, open: openMtd - taggedMtd, tagged: taggedMtd, converted, cancelled, noLead: mine.filter(o => isMtd(o) && leadCheck(o).status !== 'ok').length, commit, expected: commit != null ? Math.round((commit * day) / daysInMonth) : null },
      book: {
        open: old.length,
        matched: old.filter(o => !!carOf(o)).length,
        aged: old.filter(o => (o.aging ?? 0) > AGED).length,
        oldest: old.reduce<number | null>((m, o) => (o.aging != null && (m == null || o.aging > m) ? o.aging : m), null),
        noLou: old.filter(o => !o.lou && o.input.payment_type !== 'cash').length,
      },
    }
  })

  // Registered? — sales register (reg no. / date) by RCO# or matched chassis, else Toyota's JPJ flag.
  const regs: Map<string, OrderReg> = isAdvisor
    ? new Map()
    : await getRegistrations(rows.map(o => ({ rco_no: o.rco_no, chassis: carOf(o)?.chassis ?? null }))).catch(() => new Map<string, OrderReg>())
  const regOf = (o: OrderRow): OrderReg | null => regs.get(o.rco_no) ?? (o.jpj_reg ? { source: 'jpj', reg_no: null, reg_date: null } : null)

  const matched = rows.filter(o => (isAdvisor ? !!o.matched_chassis : !!carOf(o))).length
  const aged = rows.filter(o => (o.aging ?? 0) > AGED).length
  // Matched Stocks split: a chassis number vs only an FDP Seq# (car allocated, chassis not out yet).
  const matchedChassis = isAdvisor ? 0 : rows.filter(o => !!carOf(o)?.chassis).length
  const matchedSeq = isAdvisor ? 0 : rows.filter(o => { const c = carOf(o); return !!c && !c.chassis && !!c.seq }).length
  const canUpload = can.uploadProof(user.role)

  // Owner / Manager table — compact (no sideways scroll): RCO · Car · Customer · SA · Aging ·
  // Order type · LoU · Status · Car matched / expected car · Tgt reg.
  const expectedOf = (o: OrderRow) => {
    const c = codeSupply.get(String(o.model_code ?? '').trim().toUpperCase())
    if (!c) return <span className="neg">No allocation info</span>
    if (c.free > 0) return <span>{c.free} free in stock · {c.incoming} in {monthName} FDP for {c.waiting} waiting</span>
    if (c.incoming > 0) return <span className={c.incoming < c.waiting ? 'neg' : ''}>{monthName} FDP: {c.incoming} coming for {c.waiting} waiting</span>
    return <span className="neg">No allocation · {c.waiting} waiting</span>
  }
  const table = (list: typeof rows) => (
    <table className="tbl order-tbl order-compact">
      <thead>
        <tr>
          <th>RCO</th><th>Car</th><th>Customer · lead</th><th>SA</th><th>Aging</th><th>Order type</th><th>LoU</th><th>Status</th><th>Car matched / expected</th><th>Tgt reg</th>
        </tr>
      </thead>
      <tbody>
        {list.map(o => {
          const isAged = (o.aging ?? 0) > AGED
          const car = carOf(o)
          const reg = regOf(o)
          return (
            <tr key={o.rco_no}>
              <td data-label="RCO"><b>{o.rco_no}</b><span className="dt-sub">{fmtDate(o.rco_date)}</span></td>
              <td data-label="Car">
                <b>{o.group}</b> <span className="cap">{o.model_code ?? '—'}</span>
                <span className="dt-sub">Colour {o.ext_colour ?? '—'}{o.opt_accy ? ` · ${o.opt_accy}` : ''}</span>
              </td>
              <td data-label="Customer · lead">
                {o.customer_name ?? '—'}
                {(() => {
                  const lc = leadCheck(o)
                  const sos = sosFor(lc.lead?.id)
                  return (
                    <>
                      {lc.status === 'none' ? <span className="dt-sub neg">No lead</span>
                        : <Link className={`dt-sub ${lc.status === 'late' ? 'neg' : 'pct-ok'}`} href={`/leads?sa=${encodeURIComponent(adv.short(o.advisor_name))}&f=all`}>{lc.status === 'late' ? 'Lead keyed in late' : '✓ Lead first'} · {lc.lead.title}</Link>}
                      {sos ? <span className="dt-sub">🆘 SOS approved: RM {Number(sos.meta.reply.amount ?? 0).toLocaleString('en-MY')} — {sos.meta.reply.message} ({sos.meta.reply.by})</span> : null}
                    </>
                  )
                })()}
              </td>
              <td data-label="SA">{adv.short(o.advisor_name)}</td>
              <td data-label="Aging">{o.aging == null ? '—' : <span className={isAged ? 'dt-aged' : undefined}>{o.aging} days</span>}</td>
              <td data-label="Order type">
                <OrderInputCell rcoNo={o.rco_no} field="payment_type" value={o.input.payment_type} editable={false} />
                <span className={`dt-sub${loanOf(o).risk ? ' neg' : ''}`}>{loanOf(o).label}</span>
              </td>
              {/* Owner/Manager only look at the LoU here — the SA attaches it from the Advisor view. */}
              <td data-label="LoU">
                {o.lou ? (
                  <a className="lou-link" href={`/lou/view/${o.lou.id}`} target="_blank" rel="noopener noreferrer" title={o.lou.file_name ?? 'LoU'}>
                    📄 {o.lou.finance}<span className="dt-sub">{fmtDate(dateKL(o.lou.created_at))}</span>
                  </a>
                ) : o.input.payment_type === 'loan' ? (
                  <span className="lou-need">LoU needed</span>
                ) : o.input.payment_type ? (
                  <span className="muted">Not needed</span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              <td data-label="Status">
                <OrderInputCell rcoNo={o.rco_no} field="order_status" value={o.input.order_status} editable={canTagStatus} />
                {reg ? (
                  <span className={`reg-check${o.input.order_status === 'registered' ? '' : ' todo'}`}>
                    ✓ {reg.source === 'jpj' ? 'JPJ registered (Toyota)' : `Registered${reg.reg_no ? ` · ${reg.reg_no}` : ''}${reg.reg_date ? ` · ${fmtDate(reg.reg_date)}` : ''}`}
                  </span>
                ) : null}
              </td>
              <td data-label="Car matched / expected">
                {car ? (
                  <span>
                    {car.chassis ?? <span className="muted">No chassis yet</span>}
                    <span className="dt-sub">{car.seq ? `Seq ${car.seq}` : ''}{car.seq && car.ap ? ' · ' : ''}{car.ap ? `AP ${fmtDate(car.ap)}` : ''}</span>
                  </span>
                ) : (
                  <span className="exp-car"><span className="muted">Not matched</span><span className="dt-sub">{expectedOf(o)}</span></span>
                )}
              </td>
              <td data-label="Tgt reg">
                <OrderInputCell rcoNo={o.rco_no} field="tgt_reg_date" value={o.input.tgt_reg_date} editable={false} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  const advisorTable = (list: typeof rows) => (
    <table className="tbl">
      <thead>
        <tr>
          <th>RCO no</th><th>RCO date</th><th>Model</th><th>Colour</th><th>Matched car</th><th>Customer</th>
          <th>Advisor</th><th>Status</th><th>Flags</th><th>Aging</th><th>LoU / cash proof · stock</th><th>Proofs</th>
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
              <td data-label="LoU / cash proof · stock">
                {o.lou ? (
                  <a className="lou-link" href={`/lou/view/${o.lou.id}`} title="Download the renamed file">📄 {o.lou.file_name ?? o.lou.finance}</a>
                ) : null}
                {carOf(o) ? <span className="dt-sub pct-ok">Car: {carOf(o)!.chassis ?? `Seq ${carOf(o)!.seq}`}</span> : (
                  <>
                    <LouUpload rcoNo={o.rco_no} finances={finances} replace={!!o.lou} />
                    <RequestStock rcoNo={o.rco_no} hasFile={!!o.lou} status={reqStatus.get(o.rco_no) ?? null} />
                  </>
                )}
              </td>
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

      {isAdvisor ? (
        <div className="grid">
          <Stat label={`MTD (${monthName})`} value={mtd.length} />
          <Stat label="Outstanding" value={outstanding.length} />
          <Stat label="Matched to a car" value={matched} />
          <Stat label={`Aged > ${AGED} days`} value={aged} yes={aged > 0} />
        </div>
      ) : (
        <div className="tss-page">
          {(() => {
            const t = situation?.total
            const hiewa = t?.mtdTarget ?? null
            const booked = t?.mtd ?? mtd.length
            const pctOf = (n: number, d: number | null) => (d ? Math.round((n / d) * 1000) / 10 : null)
            const paceOf = (d: number | null) => (d != null ? Math.round((d * day) / daysInMonth) : null)
            const toyota = toyotaOrderTarget
            const hiewaPace = paceOf(hiewa), toyotaPace = paceOf(toyota)
            const split = t ? `${t.mtdLeft} open · ${t.mtdSold} converted · ${t.mtdCancelled} cancelled` : `${mtd.length} open`
            // Top 3 models by outstanding (carried-forward) orders.
            const outBy = new Map<string, number>()
            for (const o of outstanding) outBy.set(o.group, (outBy.get(o.group) ?? 0) + 1)
            const top3 = [...outBy].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3)
            return (
              <div className="tss-kpis order-kpis">
                <div className={`tk${toyotaPace != null && booked < toyotaPace ? ' tk-below' : ''}`}>
                  <p className="tk-l">MTD Order vs Toyota Target</p>
                  <p className="tk-v">{booked} / {toyota ?? '—'}{toyota ? <small> · {pctOf(booked, toyota)}%</small> : null}</p>
                  <p className="tk-s">{toyota ? `${toyotaPace} expected by today · ${split}` : `Toyota order target not set yet · ${split}`}</p>
                </div>
                <div className={`tk${hiewaPace != null && booked < hiewaPace ? ' tk-below' : ''}`}>
                  <p className="tk-l">MTD Order vs Hiewa Target</p>
                  <p className="tk-v">{booked} / {hiewa ?? '—'}{hiewa ? <small> · {pctOf(booked, hiewa)}%</small> : null}</p>
                  <p className="tk-s">{hiewa ? `${hiewaPace} expected by today (day ${day} of ${daysInMonth})` : 'No Hiewa order target in the sheet'}</p>
                </div>
                <div className="tk">
                  <p className="tk-l">Outstanding Orders</p>
                  <p className="tk-v">{outstanding.length}</p>
                  <p className="tk-s">
                    {top3.length ? <>Top: {top3.map(([g, n], i) => <span key={g}>{i ? ' · ' : ''}<Link href={qs({ model: g })} className="mb-link">{g}</Link> {n}</span>)}</> : `booked before ${monthName}, not yet invoiced`}
                  </p>
                  <p className="tk-s"><Link href={qs({ f: 'nolead' })} className="neg">{rows.filter(o => leadCheck(o).status === 'none').length} without a lead</Link> · <Link href={qs({ f: 'loanrisk' })} className="neg">{rows.filter(o => loanOf(o).risk).length} loan not approved</Link></p>
                </div>
                <Link href={qs({ f: 'unmatched' })} className="tk tk-link">
                  <p className="tk-l">Matched Stocks</p>
                  <p className="tk-v">{matched}</p>
                  <p className="tk-s">{matchedChassis} with chassis no. · {matchedSeq} with Seq# only (no chassis yet) · {rows.length - matched} not matched</p>
                </Link>
                <Link href={qs({ f: 'aged' })} className={`tk tk-link${aged > 0 ? ' tk-below' : ''}`}>
                  <p className="tk-l">Aged &gt; {AGED} days</p>
                  <p className="tk-v">{aged}</p>
                  <p className="tk-s">open orders waiting more than 3 months</p>
                </Link>
              </div>
            )
          })()}

          <p className="rowlabel">Aging by model · click a red number to show those orders</p>
          <section className="lb-card model-card">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">BY MODEL</span></div>
            <span className="lb-title">Aging of open orders · {monthName} {now.getUTCFullYear()}</span>
          </header>
          <table className="tbl age-grid">
            <thead><tr><th>Model</th>{BUCKETS.map(([l]) => <th key={l}>{l} days</th>)}<th>Total</th><th>Supply</th></tr></thead>
            <tbody>
              {ageGroups.map(g => {
                const sp = supply?.[g]
                return (
                  <tr key={g}>
                    <td data-label="Model"><b>{g}</b></td>
                    {BUCKETS.map(([l, f]) => {
                      const n = ageCell(g, f)
                      return <td key={l} data-label={`${l} days`} className={l === '90+' && n ? 'neg' : ''}>{n ? (l === '90+' ? <Link href={`/orders?model=${encodeURIComponent(g)}&f=aged`} className="neg">{n}</Link> : n) : <span className="muted">—</span>}</td>
                    })}
                    <td data-label="Total"><b>{withGroup.filter(o => o.group === g).length}</b></td>
                    <td data-label="Supply" className="cap">
                      {sp ? <>{sp.waiting} waiting · {sp.free} free + {sp.incoming} incoming{sp.short >= 3 ? <b className="neg"> · short ≈{sp.short}</b> : null}</> : '—'}
                    </td>
                  </tr>
                )
              })}
              {(() => {
                const sps = Object.values(supply ?? {})
                const sum = (k: 'waiting' | 'free' | 'incoming') => sps.reduce((n, x: any) => n + (x?.[k] ?? 0), 0)
                return (
                  <tr className="age-total">
                    <td data-label="Model"><b>Total</b></td>
                    {BUCKETS.map(([l, f]) => {
                      const n = withGroup.filter(o => f(o.aging ?? 0)).length
                      return <td key={l} data-label={`${l} days`} className={l === '90+' && n ? 'neg' : ''}><b>{n || <span className="muted">—</span>}</b></td>
                    })}
                    <td data-label="Total"><b>{withGroup.length}</b></td>
                    <td data-label="Supply" className="cap">{supply ? <>{sum('waiting')} waiting · {sum('free')} free + {sum('incoming')} incoming</> : '—'}</td>
                  </tr>
                )
              })()}
            </tbody>
          </table>
          </section>
        </div>
      )}

      {!isAdvisor && board.length ? (
        <div className="tss-page">
          <p className="rowlabel">SA bookings{model ? ` — ${model}` : ''} · click a name to show their bookings</p>
          <OrderBoard entries={board} monthLabel={monthName} active={sa} aged={AGED} />
        </div>
      ) : null}

      {cancels.length ? (
        <div className="tss-page">
          <p className="rowlabel">Cancelled in {monthName} · {cancels.length} order{cancels.length === 1 ? '' : 's'}{cancels.filter(c => !reasonOf.get(c.rco_no)).length ? ` — ${cancels.filter(c => !reasonOf.get(c.rco_no)).length} without a reason yet` : ''}</p>
          <section className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static">CANCELLED</span></div>
              <span className="lb-title">
                {[...cancels.reduce((m, c) => { const r = reasonOf.get(c.rco_no)?.reason ?? 'No reason yet'; return m.set(r, (m.get(r) ?? 0) + 1) }, new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(' · ')}
              </span>
            </header>
            <table className="tbl age-grid">
              <thead><tr><th>Booking</th><th>SA</th><th>Car</th><th>Booked</th><th>Cancelled</th><th>Reason</th></tr></thead>
              <tbody>
                {cancels.sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at))).map(c => (
                  <tr key={c.rco_no}>
                    <td><b>{c.customer_name ?? '—'}</b><span className="dt-sub">{c.rco_no}</span></td>
                    <td>{adv.short(c.advisor_name)}</td>
                    <td>{c.model_code ?? '—'}</td>
                    <td>{fmtDate(c.rco_date)}</td>
                    <td>{fmtDate(String(c.closed_at).slice(0, 10))}</td>
                    <td>
                      <CancelReasonCell rcoNo={c.rco_no} reason={reasonOf.get(c.rco_no)?.reason ?? null} reasons={CANCEL_REASONS} editable={isAdvisor || user.role === 'owner' || user.role === 'manager'} />
                      {reasonOf.get(c.rco_no)?.by ? <span className="dt-sub">by {reasonOf.get(c.rco_no).by}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      ) : null}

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
          <div className="quick-f" role="group" aria-label="Quick filters">
            <span className="cap">Needs action:</span>
            {QUICK.map(([k, label]) => (
              <Link key={k} href={qs({ f: quick === k ? null : k })} className={`qf${quick === k ? ' on' : ''}`}>{label} <b>{quickCount(k)}</b></Link>
            ))}
          </div>
          {listed.length ? render(listed) : <div className="empty">No open bookings match these filters.</div>}
        </>
      )}

      {parkedGone.length ? (
        <>
          <p className="rowlabel" style={{ marginTop: 28 }}>Parking at another outlet — no longer in our STM ({parkedGone.length}) · set Registered when the other outlet registers it (counts as SA sale + commission, not Toyota sale)</p>
          <section className="lb-card model-card">
            <header className="lb-head">
              <div className="lb-tabs"><span className="on lb-tab-static">PARKING</span></div>
              <span className="lb-title">Our bookings parked out</span>
            </header>
            <table className="tbl age-grid">
              <thead><tr><th>Customer</th><th>SA</th><th>Model</th><th>Booked</th><th>Parking since</th><th>Status</th></tr></thead>
              <tbody>
                {parkedGone.map(p => (
                  <tr key={p.rco_no}>
                    <td><b>{p.customer_name ?? '—'}</b><span className="dt-sub">{p.rco_no}</span></td>
                    <td>{adv.short(p.advisor_name)}</td>
                    <td>{groupOf(groupMap, p.model_code)}<span className="dt-sub">{p.model_code ?? '—'}</span></td>
                    <td>{fmtDate(p.rco_date)}</td>
                    <td>{fmtDate(p.set_on)}</td>
                    <td><OrderInputCell rcoNo={p.rco_no} field="order_status" value="parking" editable={canTagStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </>
  )
}
