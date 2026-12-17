import 'server-only'
import { supabase, supabaseConfigured } from '@/lib/supabase'
import { can } from '@/lib/roles'
import type { SessionUser } from '@/lib/session-core'
import {
  DISBURSEMENT_CUTOFF,
  type DealerAllocation,
  type DealerOrder,
  type DealerSale,
  type DealerStock,
  type ProofKind,
} from './types'

// Server-only reads for the Sales / Orders / Stock tabs + payment proofs, with
// role scoping: Advisors only see their own sales & orders (matched on advisor
// name, case-insensitive). Customer data is NAME ONLY — customer_ref is never selected.

// ── helpers ───────────────────────────────────────────────────────────────
const PAGE = 1000 // PostgREST caps a response at 1000 rows → page with .range()

type PageResult = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

async function fetchAll<T>(label: string, build: (from: number, to: number) => PageResult): Promise<T[]> {
  if (!supabaseConfigured) return []
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) {
      console.warn(`[KKH] could not read ${label}:`, error.message)
      break
    }
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

// ilike with no wildcards = case-insensitive equality (escape the wildcard chars).
const likeExact = (s: string) => s.trim().replace(/[\\%_]/g, c => '\\' + c)

/** True when the user is an Advisor without a linked advisor name (they see nothing). */
export const advisorUnlinked = (user: SessionUser) => !can.seeAllDealerData(user.role) && !user.advisor_name?.trim()

/** Same advisor (case/space-insensitive). */
export const sameAdvisor = (a: string | null | undefined, b: string | null | undefined) => !!norm(a) && norm(a) === norm(b)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM-DD' → '12 Dec 2026' (string maths — no timezone shift). */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  if (!m) return d
  return `${m[3]}/${m[2]}/${m[1].slice(2)}` // DD/MM/YY everywhere (owner's choice)
}

/** 'YYYY-MM' → 'Dec 2026'. */
export function fmtMonth(ym: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(ym)
  return m ? `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : ym
}

/** Today in Malaysia as 'YYYY-MM-DD'. */
export const todayKL = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())

/** Whole days between a 'YYYY-MM-DD' date and today (KL). */
export function daysSince(d: string | null | undefined): number | null {
  if (!d) return null
  const a = Date.parse(d.slice(0, 10) + 'T00:00:00Z')
  const b = Date.parse(todayKL() + 'T00:00:00Z')
  return Number.isNaN(a) ? null : Math.max(0, Math.round((b - a) / 86400_000))
}

// ── payment proofs ────────────────────────────────────────────────────────
export type ProofStatus = 'submitted' | 'verified' | 'rejected'

export type ProofRow = {
  id: number
  kind: ProofKind
  chassis_no: string | null
  rco_no: string | null
  amount: number
  received_date: string
  file_name: string | null
  file_mime: string | null
  note: string | null
  status: ProofStatus
  uploaded_by: number | null
  uploaded_by_name: string | null
  verified_by_name: string | null
  verified_at: string | null
  reject_reason: string | null
  created_at: string
}

/** A proof waiting for review, with a short description of the car it belongs to. */
export type PendingProof = ProofRow & { car: string; customer_name: string | null; advisor_name: string | null }

const PROOF_COLS =
  'id,kind,chassis_no,rco_no,amount,received_date,file_name,file_mime,note,status,uploaded_by,uploaded_by_name,verified_by_name,verified_at,reject_reason,created_at'

export type ProofFilter = {
  status?: ProofStatus
  chassis_nos?: string[]
  rco_nos?: string[]
  /** only proofs that have a chassis_no / rco_no */
  with?: 'chassis' | 'rco'
}

/** Payment proofs, newest first. Filters are optional; chassis/rco lists are chunked. */
export async function getProofs(filter: ProofFilter = {}): Promise<ProofRow[]> {
  const base = () => {
    let q = supabase.from('payment_proofs').select(PROOF_COLS)
    if (filter.status) q = q.eq('status', filter.status)
    if (filter.with === 'chassis') q = q.not('chassis_no', 'is', null)
    if (filter.with === 'rco') q = q.not('rco_no', 'is', null)
    return q
  }
  const lists: Array<['chassis_no' | 'rco_no', string[]]> = []
  if (filter.chassis_nos) lists.push(['chassis_no', filter.chassis_nos])
  if (filter.rco_nos) lists.push(['rco_no', filter.rco_nos])

  let rows: ProofRow[]
  if (lists.length === 0) {
    rows = await fetchAll<ProofRow>('payment proofs', (f, t) => base().order('id', { ascending: false }).range(f, t))
  } else {
    const byId = new Map<number, ProofRow>()
    for (const [col, values] of lists) {
      const uniq = [...new Set(values.filter(Boolean))]
      for (let i = 0; i < uniq.length; i += 200) {
        const chunk = uniq.slice(i, i + 200)
        const got = await fetchAll<ProofRow>('payment proofs', (f, t) => base().in(col, chunk).order('id').range(f, t))
        got.forEach(p => byId.set(p.id, p))
      }
    }
    rows = [...byId.values()].sort((a, b) => b.id - a.id)
  }
  return rows.map(p => ({ ...p, amount: Number(p.amount) }))
}

/** Proofs waiting for a check (only for roles that can verify; everyone else gets []). */
export async function getPendingProofs(user: SessionUser): Promise<PendingProof[]> {
  if (!can.verifyPayment(user.role)) return []
  const proofs = await getProofs({ status: 'submitted' })
  if (proofs.length === 0) return []

  const chassis = [...new Set(proofs.map(p => p.chassis_no).filter((c): c is string => !!c))]
  const rcos = [...new Set(proofs.map(p => p.rco_no).filter((r): r is string => !!r))]
  const sales = new Map<string, Pick<DealerSale, 'chassis_no' | 'model_code' | 'reg_no' | 'customer_name' | 'advisor_name'>>()
  const orders = new Map<string, Pick<DealerOrder, 'rco_no' | 'model_code' | 'customer_name' | 'advisor_name'>>()
  for (let i = 0; i < chassis.length; i += 200) {
    const { data } = await supabase
      .from('dealer_sales')
      .select('chassis_no,model_code,reg_no,customer_name,advisor_name')
      .in('chassis_no', chassis.slice(i, i + 200))
    ;(data ?? []).forEach((s: any) => sales.set(s.chassis_no, s))
  }
  for (let i = 0; i < rcos.length; i += 200) {
    const { data } = await supabase
      .from('dealer_orders')
      .select('rco_no,model_code,customer_name,advisor_name')
      .in('rco_no', rcos.slice(i, i + 200))
    ;(data ?? []).forEach((o: any) => orders.set(o.rco_no, o))
  }

  return proofs.map(p => {
    const s = p.chassis_no ? sales.get(p.chassis_no) : undefined
    const o = p.rco_no ? orders.get(p.rco_no) : undefined
    const model = s?.model_code ?? o?.model_code ?? null
    const ref = s?.reg_no || p.chassis_no || (p.rco_no ? `RCO ${p.rco_no}` : '')
    return {
      ...p,
      car: [model, ref].filter(Boolean).join(' · ') || '—',
      customer_name: s?.customer_name ?? o?.customer_name ?? null,
      advisor_name: s?.advisor_name ?? o?.advisor_name ?? null,
    }
  })
}

/** Advisor ownership check (server-side): every reference given must belong to the advisor. */
export async function advisorOwns(user: SessionUser, ref: { chassis_no?: string | null; rco_no?: string | null }): Promise<boolean> {
  const name = user.advisor_name?.trim()
  if (!name) return false
  const chassis = ref.chassis_no?.trim()
  const rco = ref.rco_no?.trim()
  if (!chassis && !rco) return false
  const like = likeExact(name)

  const hit = async (table: 'dealer_sales' | 'dealer_orders', col: string, value: string) => {
    const { data, error } = await supabase.from(table).select(col).eq(col, value).ilike('advisor_name', like).limit(1)
    return !error && (data ?? []).length > 0
  }
  if (chassis && !((await hit('dealer_sales', 'chassis_no', chassis)) || (await hit('dealer_orders', 'matched_chassis', chassis)))) return false
  if (rco && !((await hit('dealer_orders', 'rco_no', rco)) || (await hit('dealer_sales', 'rco_no', rco)))) return false
  return true
}

// ── sales ─────────────────────────────────────────────────────────────────
export type Disbursement = 'cash' | 'before_cutoff' | 'received' | 'submitted' | 'awaiting'

export const DISBURSEMENT_LABEL: Record<Disbursement, string> = {
  cash: 'Cash',
  before_cutoff: 'Received',
  received: 'Received ✓',
  submitted: 'Proof to check',
  awaiting: 'Awaiting bank',
}

export type SaleRow = Omit<DealerSale, 'customer_ref'> & {
  financed: boolean
  disbursement: Disbursement
  proofs: ProofRow[]
}

export type SalesOpts = { q?: string; month?: string }

const SALE_COLS =
  'chassis_no,invoice_no,invoice_date,model_code,colour,reg_no,reg_date,rco_no,customer_name,advisor_code,advisor_name,invoice_amount,hp_amount,bank_code'

/** Text (model / customer / reg / chassis / advisor / invoice) + month ('YYYY-MM') filter. */
export function filterSales<T extends Omit<DealerSale, 'customer_ref'>>(rows: T[], opts: SalesOpts = {}): T[] {
  const q = opts.q?.trim().toLowerCase()
  const month = opts.month && /^\d{4}-\d{2}$/.test(opts.month) ? opts.month : null
  return rows.filter(r => {
    if (month && !(r.reg_date ?? r.invoice_date ?? '').startsWith(month)) return false
    if (!q) return true
    return [r.model_code, r.customer_name, r.reg_no, r.chassis_no, r.advisor_name, r.invoice_no, r.colour]
      .some(v => (v ?? '').toLowerCase().includes(q))
  })
}

/** Sales newest first, with proofs + disbursement status. Advisors: own rows only. */
export async function getSales(user: SessionUser, opts?: SalesOpts): Promise<SaleRow[]> {
  if (advisorUnlinked(user)) return []
  const scoped = !can.seeAllDealerData(user.role)
  const like = likeExact(user.advisor_name ?? '')

  const sales = await fetchAll<Omit<DealerSale, 'customer_ref'>>('sales', (f, t) => {
    let q = supabase.from('dealer_sales').select(SALE_COLS)
    if (scoped) q = q.ilike('advisor_name', like)
    return q.order('invoice_date', { ascending: false, nullsFirst: false }).order('chassis_no').range(f, t)
  })
  if (sales.length === 0) return []

  // Everyone sees every proof (all roles) — fetch them all once; scoped advisors fetch by chassis.
  const proofs = scoped
    ? await getProofs({ chassis_nos: sales.map(s => s.chassis_no) })
    : await getProofs({ with: 'chassis' })
  const byChassis = new Map<string, ProofRow[]>()
  for (const p of proofs) {
    if (!p.chassis_no) continue
    const list = byChassis.get(p.chassis_no) ?? []
    list.push(p)
    byChassis.set(p.chassis_no, list)
  }

  const rows: SaleRow[] = sales.map(s => {
    const list = byChassis.get(s.chassis_no) ?? []
    const financed = Number(s.hp_amount ?? 0) > 0 || !!s.bank_code
    const bank = list.filter(p => p.kind === 'bank_disbursement')
    let disbursement: Disbursement
    if (!financed) disbursement = 'cash'
    else if (bank.some(p => p.status === 'verified')) disbursement = 'received'
    else if (!s.invoice_date || s.invoice_date < DISBURSEMENT_CUTOFF) disbursement = 'before_cutoff'
    else if (bank.some(p => p.status === 'submitted')) disbursement = 'submitted'
    else disbursement = 'awaiting'
    return { ...s, financed, disbursement, proofs: list }
  })
  return opts ? filterSales(rows, opts) : rows
}

// ── orders ────────────────────────────────────────────────────────────────
export type PaymentType = 'cash' | 'loan' | 'po'
export const PAYMENT_TYPES: Array<[PaymentType, string]> = [['cash', 'Cash'], ['loan', 'Loan'], ['po', 'PO']]
// Owner / Manager's Status per booking (A–Z, owner 17 Dec 2026):
//   Awaiting   = cash deal awaiting allocation / loan approved, finding stock / chassis allocated, awaiting swap or D2D
//   Parked     = another outlet's booking parked with us (Toyota sales only — lib/park.ts)
//   Parking    = our booking parked at another outlet (SA sale + commission, not a Toyota sale — lib/park.ts)
//   Pending    = pending loan approval / loan submission
//   Registered = registered / registering
//   Tagged     = tagged with a chassis or Seq#, in progress to register
export type KkhOrderStatus = 'awaiting' | 'parked' | 'parking' | 'pending' | 'registered' | 'tagged'
export const ORDER_STATUSES: Array<[KkhOrderStatus, string]> = [['awaiting', 'Awaiting'], ['parked', 'Parked'], ['parking', 'Parking'], ['pending', 'Pending'], ['registered', 'Registered'], ['tagged', 'Tagged']]

/** Orders tab inputs (kept in order_inputs, never touched by a sync):
 *  payment_type = Order Type and tgt_reg_date = Tgt Reg (the SA's), order_status = Status (Owner/Manager's). */
export type OrderInput = { payment_type: PaymentType | null; tgt_reg_date: string | null; order_status: KkhOrderStatus | null }

/** Latest Letter of Undertaking attached to a booking (order_lou). */
export type OrderLou = { id: number; finance: string; file_name: string | null; uploaded_by_name: string | null; created_at: string }

export type OrderRow = DealerOrder & { aging: number | null; proofs: ProofRow[]; input: OrderInput; lou: OrderLou | null }

const ORDER_COLS =
  'rco_no,rco_date,ap_date,fdp_seq,model_code,matched_chassis,ext_colour,int_colour,opt_accy,model_year,advisor_name,customer_name,order_status,down_payment,e_drafter,e_excise,trade_in,jpj_reg,di_date,rco_aging_days'

/** Active bookings (oldest first) with proofs attached by RCO. Advisors: own rows only. */
export async function getOrders(user: SessionUser): Promise<OrderRow[]> {
  if (advisorUnlinked(user)) return []
  const scoped = !can.seeAllDealerData(user.role)
  const like = likeExact(user.advisor_name ?? '')

  const orders = await fetchAll<DealerOrder>('orders', (f, t) => {
    let q = supabase.from('dealer_orders').select(ORDER_COLS).eq('active', true)
    if (scoped) q = q.ilike('advisor_name', like)
    return q.order('rco_date', { ascending: true, nullsFirst: false }).order('rco_no').range(f, t)
  })
  if (orders.length === 0) return []

  const rcoNos = orders.map(o => o.rco_no)
  const [proofs, inputs, lous] = await Promise.all([getProofs({ rco_nos: rcoNos }), getOrderInputs(rcoNos), getOrderLous(rcoNos)])
  const byRco = new Map<string, ProofRow[]>()
  for (const p of proofs) {
    if (!p.rco_no) continue
    const list = byRco.get(p.rco_no) ?? []
    list.push(p)
    byRco.set(p.rco_no, list)
  }
  return orders.map(o => ({
    ...o,
    aging: o.rco_aging_days ?? daysSince(o.rco_date),
    proofs: byRco.get(o.rco_no) ?? [],
    input: inputs.get(o.rco_no) ?? { payment_type: null, tgt_reg_date: null, order_status: null },
    lou: lous.get(o.rco_no) ?? null,
  }))
}

/** Latest LoU per RCO. Missing table → empty (run order-inputs.sql). */
async function getOrderLous(rcoNos: string[]): Promise<Map<string, OrderLou>> {
  const out = new Map<string, OrderLou>()
  const uniq = [...new Set(rcoNos.filter(Boolean))]
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase
      .from('order_lou')
      .select('id,rco_no,finance,file_name,uploaded_by_name,created_at')
      .in('rco_no', uniq.slice(i, i + 200))
      .order('created_at', { ascending: true })
    if (error) {
      console.warn('[KKH] could not read LoUs:', error.message)
      break
    }
    for (const r of data ?? []) out.set(r.rco_no, { id: r.id, finance: r.finance, file_name: r.file_name, uploaded_by_name: r.uploaded_by_name, created_at: r.created_at })
  }
  return out
}

/** Finance company codes seen in past sales (most used first) — suggestions for the LoU form. */
export async function getFinanceCodes(): Promise<string[]> {
  const rows = await fetchAll<{ bank_code: string | null }>('finance codes', (f, t) =>
    supabase.from('dealer_sales').select('bank_code').not('bank_code', 'is', null).order('chassis_no').range(f, t),
  )
  const count = new Map<string, number>()
  for (const r of rows) {
    const c = (r.bank_code ?? '').trim().toUpperCase()
    if (c) count.set(c, (count.get(c) ?? 0) + 1)
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}

/** Registration found for a booking: from the sales register (reg no. + date), else Toyota's STM JPJ flag. */
export type OrderReg = { source: 'sales' | 'jpj'; reg_no: string | null; reg_date: string | null }

/** Registered cars among these bookings — looked up in dealer_sales by RCO# and by chassis. */
export async function getRegistrations(refs: Array<{ rco_no: string; chassis: string | null }>): Promise<Map<string, OrderReg>> {
  const out = new Map<string, OrderReg>()
  const byChassis = new Map<string, string>() // chassis → rco
  for (const r of refs) if (r.chassis) byChassis.set(r.chassis.trim().toUpperCase(), r.rco_no)
  const rcos = [...new Set(refs.map(r => r.rco_no))]
  const chassis = [...byChassis.keys()]
  const take = (rco: string, s: { reg_no: string | null; reg_date: string | null }) => {
    if (!s.reg_no && !s.reg_date) return
    const prev = out.get(rco)
    if (!prev || (!prev.reg_date && s.reg_date)) out.set(rco, { source: 'sales', reg_no: s.reg_no, reg_date: s.reg_date })
  }
  for (let i = 0; i < rcos.length; i += 200) {
    const { data } = await supabase.from('dealer_sales').select('rco_no,reg_no,reg_date').in('rco_no', rcos.slice(i, i + 200))
    for (const s of (data ?? []) as any[]) if (s.rco_no) take(s.rco_no, s)
  }
  for (let i = 0; i < chassis.length; i += 200) {
    const { data } = await supabase.from('dealer_sales').select('chassis_no,reg_no,reg_date').in('chassis_no', chassis.slice(i, i + 200))
    for (const s of (data ?? []) as any[]) {
      const rco = byChassis.get(String(s.chassis_no).trim().toUpperCase())
      if (rco) take(rco, s)
    }
  }
  return out
}

/** A timestamp → its Malaysia date 'YYYY-MM-DD'. */
export const dateKL = (ts: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(ts))

/** Orders tab inputs (Order Type, Tgt Reg, Status) by RCO. Missing table → empty (run order-inputs.sql). */
async function getOrderInputs(rcoNos: string[]): Promise<Map<string, OrderInput>> {
  const out = new Map<string, OrderInput>()
  const uniq = [...new Set(rcoNos.filter(Boolean))]
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase.from('order_inputs').select('rco_no,payment_type,tgt_reg_date,order_status').in('rco_no', uniq.slice(i, i + 200))
    if (error) {
      console.warn('[KKH] could not read order inputs:', error.message)
      break
    }
    for (const r of data ?? []) out.set(r.rco_no, { payment_type: r.payment_type ?? null, tgt_reg_date: r.tgt_reg_date ?? null, order_status: r.order_status ?? null })
  }
  return out
}

// ── stock ─────────────────────────────────────────────────────────────────
export type StockRow = DealerStock & {
  tagged: boolean
  /** customer name (when allowed), 'Tagged', or 'Free stock (FFS)' */
  tag_label: string
}

const STOCK_COLS =
  'stock_key,stock_type,fdp_month,fdp_seq,ap_date,sdp_date,di_date,outlet_receipt_date,model_code,chassis_no,engine_no,ext_colour,int_colour,model_year,rco_no'
const ALLOC_COLS =
  'alloc_key,fdp_type,fdp_seq,allocation_plan_date,allocation_date,payment_due_date,sdp_date,di_date,model_code,chassis_no,colour,rco_no,reserved,remarks'

/** ALL active stock + allocation plan (everyone who can open Stock sees all of it). */
export async function getStock(user: SessionUser): Promise<{ stock: StockRow[]; allocations: DealerAllocation[] }> {
  const [stock, allocations] = await Promise.all([
    fetchAll<DealerStock>('stock', (f, t) =>
      supabase.from('dealer_stock').select(STOCK_COLS).eq('active', true).order('model_code').order('stock_key').range(f, t),
    ),
    fetchAll<DealerAllocation>('allocations', (f, t) =>
      supabase
        .from('dealer_allocations')
        .select(ALLOC_COLS)
        .eq('active', true)
        .order('allocation_plan_date', { ascending: true, nullsFirst: false })
        .order('alloc_key')
        .range(f, t),
    ),
  ])

  // Customer names for tagged stock come from the booking (dealer_orders) with that RCO.
  const rcos = [...new Set(stock.map(s => s.rco_no).filter((r): r is string => !!r))]
  const orders = new Map<string, { customer_name: string | null; advisor_name: string | null }>()
  for (let i = 0; i < rcos.length; i += 200) {
    const { data } = await supabase
      .from('dealer_orders')
      .select('rco_no,customer_name,advisor_name')
      .in('rco_no', rcos.slice(i, i + 200))
    ;(data ?? []).forEach((o: any) => orders.set(o.rco_no, o))
  }
  const seeAll = can.seeAllDealerData(user.role)

  return {
    stock: stock.map(s => {
      if (!s.rco_no) return { ...s, tagged: false, tag_label: 'Free stock (FFS)' }
      const o = orders.get(s.rco_no)
      const mayName = !!o?.customer_name && (seeAll || sameAdvisor(o.advisor_name, user.advisor_name))
      return { ...s, tagged: true, tag_label: mayName ? o!.customer_name! : 'Tagged' }
    }),
    allocations,
  }
}
