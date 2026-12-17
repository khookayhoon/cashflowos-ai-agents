// Pure parsers for the Toyota/UMW dealer portal exports (no I/O, no Next/server imports,
// so the module also loads under `node --experimental-strip-types` for checks).
// Customer data is NAME ONLY: address / phone / email / birth date / sex / race / deposit
// columns are never read.
import * as XLSX from 'xlsx'
import type {
  DealerAllocation,
  DealerFileKind,
  DealerOrder,
  DealerSale,
  DealerStock,
  RegisterRow,
  TssPackage,
  SsiResponse,
} from './types'

export type VehicleSaleRow = {
  chassis_no: string
  invoice_date: string | null
  model_code: string | null
  colour: string | null
  reg_no: string | null
  reg_date: string | null
  rco_no: string | null
  customer_ref: string | null
  customer_name: string | null
  advisor_code: string | null
  invoice_amount: number | null
  hp_amount: number | null
}

export type SinceOpts = { sinceDate?: string }

const DEFAULT_SINCE = '2026-01-01'

type Bin = Buffer | Uint8Array
type Cell = unknown
type Grid = Cell[][]

// ---------------------------------------------------------------------------
// File kind
// ---------------------------------------------------------------------------

export function detectKind(fileName: string): DealerFileKind | null {
  const n = fileName.toLowerCase()
  // Only spreadsheets / CSVs are Toyota exports — a PDF / Word / picture with "TSS" in its name (e.g. the
  // "TSS 3 5 Years Packages Guideline" brochure) must not replace the TSS Prepaid report (17 Dec 2026).
  if (/\.(pdf|docx?|pptx?|png|jpe?g|gif|webp|heic|txt)\s*\)?$/.test(n)) return null
  if (/vehicle sales/.test(n)) return 'vehicle_sales'
  if (/sales register/.test(n)) return 'sales_register'
  if (/stm outstanding/.test(n)) return 'stm_outstanding'
  if (/total_stock/.test(n)) return 'total_stock'
  if (/fdpdetails/.test(n)) return 'fdp_details'
  if (/\btss\b|prepaid/.test(n)) return 'tss_packages'
  if (/toyotassi|\bssi\b/.test(n)) return 'ssi_survey'
  return null
}

// The dealer portal often saves every report as "CrystalReportViewer - <timestamp>.xls",
// so when the name doesn't say what a file is, look at its column headings instead.
// Only the two Crystal reports need this (the CSV/xlsx exports keep proper names).
export const KIND_LABEL: Partial<Record<DealerFileKind, string>> = {
  vehicle_sales: 'Vehicle Sales',
  sales_register: 'Sales Register',
  tss_packages: 'TSS Prepaid',
  ssi_survey: 'Toyota SSI',
}

export function sniffKind(buf: Bin): DealerFileKind | null {
  let grid: Grid
  try {
    grid = readWorkbookGrid(buf)
  } catch {
    return null
  }
  const text = grid
    .slice(0, 40)
    .flat()
    .filter((c): c is string => typeof c === 'string')
    .map(norm)
    .join('|')
  if (text.includes(norm('Prepaid Effective From Date'))) return 'tss_packages'
  if (text.includes(norm('SSI Scoring')) && text.includes(norm('Staff ID'))) return 'ssi_survey'
  if (text.includes(norm('Sales Adv ID')) && text.includes(norm('HP Amount')) && text.includes(norm('Chassis No.'))) return 'vehicle_sales'
  if (text.includes(norm('Inv Amt (Incl GST)'))) return 'sales_register'
  return null
}

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

/** Trim, unwrap Excel-escaped ="218", '' → null. */
export function toStr(v: Cell): string | null {
  if (v === null || v === undefined) return null
  let s = typeof v === 'number' ? String(v) : String(v).trim()
  const m = /^="(.*)"$/.exec(s)
  if (m) s = m[1].trim()
  return s === '' ? null : s
}

/** Strip RM / commas / spaces; blank → null. */
export function toNum(v: Cell): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = toStr(v)
  if (s === null) return null
  s = s.replace(/^RM/i, '').replace(/[,\s]/g, '')
  let neg = false
  const p = /^\((.*)\)$/.exec(s)
  if (p) { neg = true; s = p[1] }
  if (s === '' || s === '-') return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

export function toBool(v: Cell): boolean | null {
  const s = toStr(v)
  if (s === null) return null
  const u = s.toUpperCase()
  if (u === 'Y' || u === 'YES' || u === 'TRUE') return true
  if (u === 'N' || u === 'NO' || u === 'FALSE') return false
  return null
}

/** "179 days" → 179 */
export function toDays(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  const s = toStr(v)
  if (s === null) return null
  const m = /^(-?\d+)/.exec(s.replace(/,/g, ''))
  return m ? Number(m[1]) : null
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0')
}

function ymd(y: number, m: number, d: number): string | null {
  if (!(y >= 1901 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null
  // reject impossible days (e.g. 31/02)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`
}

function serialToDate(n: number): string | null {
  if (!Number.isFinite(n) || n <= 1) return null
  const p = XLSX.SSF.parse_date_code(n)
  if (!p) return null
  return ymd(p.y, p.m, p.d)
}

/** dd/mm/yyyy, yyyy-mm-dd (optionally with time), Excel serial → 'YYYY-MM-DD'. 1900-01-01 → null. */
export function toDate(v: Cell): string | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return serialToDate(v)
  if (v instanceof Date) {
    // Should not happen (we never ask SheetJS for Date cells); use local calendar date.
    if (isNaN(v.getTime())) return null
    return ymd(v.getFullYear(), v.getMonth() + 1, v.getDate())
  }
  const s = toStr(v)
  if (s === null) return null
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s.*)?$/.exec(s)
  if (m) return ymd(Number(m[3]), Number(m[2]), Number(m[1]))
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s)
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]))
  m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s.*)?$/.exec(s)
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]))
  if (/^\d+(\.\d+)?$/.test(s)) return serialToDate(Number(s))
  return null
}

function isEndOfReport(row: Cell[]): boolean {
  return row.some((c) => typeof c === 'string' && /END OF REPORT/i.test(c))
}

function isBlank(row: Cell[]): boolean {
  return row.every((c) => toStr(c) === null)
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

/** Binary workbook (xls/xlsx) → first sheet as a grid of raw values (numbers stay serials). */
function readWorkbookGrid(buf: Bin): Grid {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true })
  const name = wb.SheetNames[0]
  if (!name) return []
  return XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false,
  })
}

function bufToText(buf: Bin): string {
  let text = new TextDecoder('utf-8').decode(buf)
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  return text
}

/** Minimal RFC-4180 CSV parser: quotes, doubled quotes, CRLF. Everything stays text. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQ = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else inQ = false
      } else field += ch
      continue
    }
    if (ch === '"') {
      // Quote only opens a quoted section at field start; elsewhere (e.g. ="218") keep it literally.
      if (field === '') inQ = true
      else field += ch
    } else if (ch === ',') {
      row.push(field); field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''
      rows.push(row); row = []
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

// ---------------------------------------------------------------------------
// Header lookup
// ---------------------------------------------------------------------------

const norm = (s: Cell) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

type ColSpec = { key: string; names: string[]; required?: boolean }

type Cols = Record<string, number>

/** Find the header row (first row within the top 30 containing every required column). */
function locateHeader(grid: Grid, specs: ColSpec[], label: string): { headerIdx: number; cols: Cols } {
  const required = specs.filter((s) => s.required)
  const limit = Math.min(grid.length, 30)
  let best = -1
  let bestHits = 0
  for (let r = 0; r < limit; r++) {
    const cells = (grid[r] ?? []).map(norm)
    const hits = required.filter((s) => s.names.some((n) => cells.includes(norm(n)))).length
    if (hits > bestHits) { bestHits = hits; best = r }
    if (hits === required.length) {
      const cols: Cols = {}
      for (const s of specs) {
        const idx = s.names.map((n) => cells.indexOf(norm(n))).find((i) => i >= 0)
        cols[s.key] = idx ?? -1
      }
      return { headerIdx: r, cols }
    }
  }
  const cells = best >= 0 ? (grid[best] ?? []).map(norm) : []
  const missing = required.filter((s) => !s.names.some((n) => cells.includes(norm(n)))).map((s) => `'${s.names[0]}'`)
  throw new Error(`${label}: missing column${missing.length > 1 ? 's' : ''} ${missing.join(', ')}`)
}

function getter(row: Cell[], cols: Cols) {
  return (key: string): Cell => {
    const i = cols[key]
    return i === undefined || i < 0 ? null : row[i] ?? null
  }
}

function dataRows(grid: Grid, headerIdx: number, specs: ColSpec[]): Cell[][] {
  const headerNames = new Set(specs.flatMap((s) => s.names.map(norm)))
  const out: Cell[][] = []
  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r] ?? []
    if (isBlank(row) || isEndOfReport(row)) continue
    // repeated header rows (page breaks in report exports)
    const hdrHits = row.filter((c) => typeof c === 'string' && headerNames.has(norm(c))).length
    if (hdrHits >= 3) continue
    out.push(row)
  }
  return out
}

function dedupe<T>(rows: T[], key: (r: T) => string): T[] {
  const m = new Map<string, T>()
  for (const r of rows) {
    const k = key(r)
    m.delete(k) // last wins, keep last position
    m.set(k, r)
  }
  return [...m.values()]
}

// ---------------------------------------------------------------------------
// Vehicle Sales
// ---------------------------------------------------------------------------

const VS_COLS: ColSpec[] = [
  { key: 'invoice_date', names: ['Inv Date', 'Invoice Date'], required: true },
  { key: 'chassis_no', names: ['Chassis No.', 'Chassis No', 'Chassis'], required: true },
  { key: 'model_code', names: ['Model Code'], required: true },
  { key: 'colour', names: ['Colour', 'Color'] },
  { key: 'reg_no', names: ['Reg No.', 'Reg No'] },
  { key: 'reg_date', names: ['Reg Dt', 'Reg Date'] },
  { key: 'rco_no', names: ['RCO No.', 'RCO No'] },
  { key: 'customer_ref', names: ['CUST ID', 'Customer ID'] },
  { key: 'customer_name', names: ['Customer Name'] },
  { key: 'hp_amount', names: ['HP Amount'], required: true },
  { key: 'invoice_amount', names: ['Invoice amount', 'Invoice Amt'], required: true },
  { key: 'advisor_code', names: ['Sales Adv ID', 'Sales Advisor ID'] },
]

export function parseVehicleSales(buf: Bin, opts: SinceOpts = {}): VehicleSaleRow[] {
  const since = opts.sinceDate ?? DEFAULT_SINCE
  const grid = readWorkbookGrid(buf)
  const { headerIdx, cols } = locateHeader(grid, VS_COLS, 'Vehicle Sales')
  const out: VehicleSaleRow[] = []
  for (const row of dataRows(grid, headerIdx, VS_COLS)) {
    const g = getter(row, cols)
    const chassis = toStr(g('chassis_no'))
    if (!chassis) continue
    const invoice_date = toDate(g('invoice_date'))
    // Sales count by REGISTRATION date: keep a car invoiced before `since` (e.g. late
    // December) when it was registered on/after `since`.
    const regDate = toDate(g('reg_date'))
    if (!invoice_date || (invoice_date < since && !(regDate && regDate >= since))) continue
    out.push({
      chassis_no: chassis.toUpperCase(),
      invoice_date,
      model_code: toStr(g('model_code')),
      colour: toStr(g('colour')),
      reg_no: toStr(g('reg_no')),
      reg_date: toDate(g('reg_date')),
      rco_no: toStr(g('rco_no')),
      customer_ref: toStr(g('customer_ref')),
      customer_name: toStr(g('customer_name')),
      advisor_code: toStr(g('advisor_code')),
      invoice_amount: toNum(g('invoice_amount')),
      hp_amount: toNum(g('hp_amount')),
    })
  }
  return dedupe(out, (r) => r.chassis_no)
}

// ---------------------------------------------------------------------------
// Sales Register (no usable header: index-based)
// ---------------------------------------------------------------------------

const SR = {
  seq: 0,
  customer_ref: 1,
  customer_name: 2,
  advisor_code: 3,
  advisor_name: 4,
  model_code: 5,
  chassis_no: 6,
  reg_no: 7,
  invoice_no: 12,
  invoice_date: 13,
  rco_date: 21,
  bank_code: 27,
  invoice_total: 33,
} as const

// Note: column 29 '*' is NOT a reliable cash flag (it also appears on financed rows that
// carry a bank code), so only blank / '000' count as "no bank" here. Cash buyers are
// resolved in mergeSales via hp_amount = 0.
function cleanBank(v: Cell): string | null {
  const b = toStr(v)
  if (!b || /^0+$/.test(b)) return null
  return b.toUpperCase()
}

export function parseSalesRegister(buf: Bin, opts: SinceOpts = {}): RegisterRow[] {
  const since = opts.sinceDate ?? DEFAULT_SINCE
  const grid = readWorkbookGrid(buf)
  const out: RegisterRow[] = []
  for (const row of grid) {
    if (!row || isBlank(row) || isEndOfReport(row)) continue
    // Data rows start with a numeric sequence number; header/title rows don't.
    if (toNum(row[SR.seq]) === null) continue
    const chassis = toStr(row[SR.chassis_no])
    if (!chassis) continue
    const invoice_date = toDate(row[SR.invoice_date])
    // Keep two months before `since` so a late-December invoice registered in January
    // still finds its register details (the Vehicle Sales report decides which cars count).
    const regSince = new Date(Date.parse(since + 'T00:00:00Z') - 62 * 86400_000).toISOString().slice(0, 10)
    if (!invoice_date || invoice_date < regSince) continue
    out.push({
      chassis_no: chassis.toUpperCase(),
      invoice_no: toStr(row[SR.invoice_no]),
      invoice_date,
      rco_date: toDate(row[SR.rco_date]),
      customer_ref: toStr(row[SR.customer_ref]),
      customer_name: toStr(row[SR.customer_name]),
      advisor_code: toStr(row[SR.advisor_code]),
      advisor_name: toStr(row[SR.advisor_name]),
      model_code: toStr(row[SR.model_code]),
      reg_no: toStr(row[SR.reg_no]),
      bank_code: cleanBank(row[SR.bank_code]),
      invoice_total: toNum(row[SR.invoice_total]),
    })
  }
  if (grid.length > 0 && out.length === 0 && grid.some((r) => r && toNum(r[SR.seq]) !== null && toStr(r[SR.chassis_no]) === null)) {
    throw new Error('Sales Register: unexpected layout (no chassis number in column 7)')
  }
  return dedupe(out, (r) => r.chassis_no)
}

// ---------------------------------------------------------------------------
// Merge Vehicle Sales + Register → DealerSale
// ---------------------------------------------------------------------------

export function mergeSales(vs: VehicleSaleRow[], reg: RegisterRow[]): DealerSale[] {
  const byChassis = new Map<string, RegisterRow>()
  const advisorNames = new Map<string, string>()
  for (const r of reg) {
    byChassis.set(r.chassis_no, r)
    if (r.advisor_code && r.advisor_name) advisorNames.set(r.advisor_code, r.advisor_name)
  }
  return vs.map((v) => {
    const r = byChassis.get(v.chassis_no)
    const advisor_code = v.advisor_code ?? r?.advisor_code ?? null
    return {
      chassis_no: v.chassis_no,
      invoice_no: r?.invoice_no ?? null,
      invoice_date: v.invoice_date ?? r?.invoice_date ?? null,
      model_code: v.model_code ?? r?.model_code ?? null,
      colour: v.colour,
      reg_no: v.reg_no ?? r?.reg_no ?? null,
      reg_date: v.reg_date,
      rco_no: v.rco_no,
      rco_date: r?.rco_date ?? null,
      customer_ref: v.customer_ref ?? r?.customer_ref ?? null,
      customer_name: v.customer_name ?? r?.customer_name ?? null,
      advisor_code,
      advisor_name: r?.advisor_name ?? (advisor_code ? advisorNames.get(advisor_code) ?? null : null),
      invoice_amount: v.invoice_amount,
      hp_amount: v.hp_amount,
      bank_code: v.hp_amount === 0 ? null : r?.bank_code ?? null,
    }
  })
}

// ---------------------------------------------------------------------------
// STM Outstanding (open bookings, CSV)
// ---------------------------------------------------------------------------

const STM_COLS: ColSpec[] = [
  { key: 'rco_no', names: ['RCO No', 'RCO No.'], required: true },
  { key: 'rco_date', names: ['RCO Date'], required: true },
  { key: 'ap_date', names: ['AP (Date)', 'AP Date'] },
  { key: 'fdp_seq', names: ['FDPSeq', 'FDP Seq', 'FDP Sequence'] },
  { key: 'model_code', names: ['Model Code'], required: true },
  { key: 'matched_chassis', names: ['Matched Chassis'] },
  { key: 'ext_colour', names: ['Exterior Color', 'Exterior Colour'] },
  { key: 'int_colour', names: ['Interior Color', 'Interior Colour'] },
  { key: 'accessories', names: ['Accessories'] },
  { key: 'model_year', names: ['Year'] },
  { key: 'advisor_name', names: ['SA Name'] },
  { key: 'customer_name', names: ['Customer Name'] },
  { key: 'di_date', names: ['DI (Date)', 'DI Date'] },
  { key: 'order_status', names: ['Order Status'] },
  { key: 'down_payment', names: ['Down Payment'] },
  { key: 'e_drafter', names: ['E-Drafter'] },
  { key: 'e_excise', names: ['E-Excise'] },
  { key: 'trade_in', names: ['Trade-In'] },
  { key: 'jpj_reg', names: ['JPJ Reg'] },
  { key: 'rco_aging_days', names: ['RCO Aging'] },
  { key: 'match_aging_days', names: ['Match Aging'] },
]

export function parseStm(buf: Bin): DealerOrder[] {
  const grid = parseCsv(bufToText(buf))
  const { headerIdx, cols } = locateHeader(grid, STM_COLS, 'STM Outstanding')
  const out: DealerOrder[] = []
  for (const row of dataRows(grid, headerIdx, STM_COLS)) {
    const g = getter(row, cols)
    const rco = toStr(g('rco_no'))
    if (!rco) continue
    const chassis = toStr(g('matched_chassis'))
    out.push({
      rco_no: rco.toUpperCase(),
      rco_date: toDate(g('rco_date')),
      ap_date: toDate(g('ap_date')),
      fdp_seq: toStr(g('fdp_seq')),
      model_code: toStr(g('model_code')),
      matched_chassis: chassis ? chassis.toUpperCase() : null,
      ext_colour: toStr(g('ext_colour')),
      int_colour: toStr(g('int_colour')),
      opt_accy: optAccy(g('accessories')),
      model_year: toNum(g('model_year')),
      advisor_name: toStr(g('advisor_name')),
      customer_name: toStr(g('customer_name')),
      order_status: toStr(g('order_status')),
      down_payment: toBool(g('down_payment')),
      e_drafter: toBool(g('e_drafter')),
      e_excise: toBool(g('e_excise')),
      trade_in: toBool(g('trade_in')),
      jpj_reg: toBool(g('jpj_reg')),
      di_date: toDate(g('di_date')),
      rco_aging_days: toDays(g('rco_aging_days')),
      match_aging_days: chassis ? toDays(g('match_aging_days')) : null,
    })
  }
  return dedupe(out, (r) => r.rco_no)
}

// ---------------------------------------------------------------------------
// TOTAL_STOCK (CSV)
// ---------------------------------------------------------------------------

const STOCK_COLS: ColSpec[] = [
  { key: 'stock_type', names: ['Type'], required: true },
  { key: 'fdp_month', names: ['FDP Month'] },
  { key: 'fdp_seq', names: ['FDP Sequence', 'FDP Seq'], required: true },
  { key: 'ap_date', names: ['AP Date'] },
  { key: 'sdp_date', names: ['SDP Date'] },
  { key: 'di_date', names: ['DI Date'] },
  { key: 'outlet_receipt_date', names: ['Outlet Receipt Date'] },
  { key: 'model_code', names: ['Model Code'], required: true },
  { key: 'chassis_no', names: ['Chassis No.', 'Chassis No'], required: true },
  { key: 'engine_no', names: ['Engine No.', 'Engine No'] },
  { key: 'ext_colour', names: ['Exterior Colour', 'Exterior Color'] },
  { key: 'int_colour', names: ['Interior Colour', 'Interior Color'] },
  { key: 'accessories', names: ['Accessories'] },
  { key: 'model_year', names: ['Year'] },
  { key: 'rco_no', names: ['RCO', 'RCO No'] },
]

// 'standard/recommended/optional' → the optional-accessories code (e.g. 'KB'); blank → null.
function optAccy(v: Cell): string | null {
  const s = toStr(v)
  if (!s || !s.includes('/')) return null
  const last = s.split('/').pop()!.trim().toUpperCase()
  return last || null
}

export function parseStock(buf: Bin): DealerStock[] {
  const grid = parseCsv(bufToText(buf))
  const { headerIdx, cols } = locateHeader(grid, STOCK_COLS, 'Total Stock')
  const out: DealerStock[] = []
  for (const row of dataRows(grid, headerIdx, STOCK_COLS)) {
    const g = getter(row, cols)
    const chassisRaw = toStr(g('chassis_no'))
    const chassis = chassisRaw ? chassisRaw.toUpperCase() : null
    const fdpMonthRaw = toStr(g('fdp_month'))
    const fdp_month = toDate(fdpMonthRaw) ?? fdpMonthRaw
    const fdp_seq = toStr(g('fdp_seq'))
    let stock_key: string | null = chassis
    if (!stock_key && (fdp_month || fdp_seq)) stock_key = `FDP:${fdp_month ?? ''}:${fdp_seq ?? ''}`
    if (!stock_key) continue
    const type = toStr(g('stock_type'))
    out.push({
      stock_key,
      stock_type: type ? type.toUpperCase() : null,
      fdp_month,
      fdp_seq,
      ap_date: toDate(g('ap_date')),
      sdp_date: toDate(g('sdp_date')),
      di_date: toDate(g('di_date')),
      outlet_receipt_date: toDate(g('outlet_receipt_date')),
      model_code: toStr(g('model_code')),
      chassis_no: chassis,
      engine_no: toStr(g('engine_no')),
      ext_colour: toStr(g('ext_colour')),
      int_colour: toStr(g('int_colour')),
      opt_accy: optAccy(g('accessories')),
      model_year: toNum(g('model_year')),
      rco_no: toStr(g('rco_no')),
    })
  }
  return dedupe(out, (r) => r.stock_key)
}

// ---------------------------------------------------------------------------
// FDPDetails (xlsx, title block then header row)
// ---------------------------------------------------------------------------

const FDP_COLS: ColSpec[] = [
  { key: 'fdp_type', names: ['FDP Type'], required: true },
  { key: 'fdp_seq', names: ['FDP Sequence', 'FDP Seq'], required: true },
  { key: 'allocation_plan_date', names: ['Allocation Plan Date'], required: true },
  { key: 'allocation_date', names: ['Allocation Date'] },
  { key: 'payment_due_date', names: ['Payment Due Date'] },
  { key: 'sdp_date', names: ['SDP', 'SDP Date'] },
  { key: 'di_date', names: ['Delivery Instruction Date', 'DI Date'] },
  { key: 'model_code', names: ['Model Code'], required: true },
  { key: 'chassis_no', names: ['Chassis Number', 'Chassis No.', 'Chassis No'], required: true },
  { key: 'colour', names: ['Color', 'Colour'] },
  { key: 'rco_no', names: ['RCO Number', 'RCO No'] },
  { key: 'reserved', names: ['Reserved'] },
  { key: 'remarks', names: ['Remarks'] },
  { key: 'opt_accy', names: ['Optional Accessories'] },
]

export function parseFdp(buf: Bin): DealerAllocation[] {
  const grid = readWorkbookGrid(buf)
  const { headerIdx, cols } = locateHeader(grid, FDP_COLS, 'FDP Details')
  const out: DealerAllocation[] = []
  for (const row of dataRows(grid, headerIdx, FDP_COLS)) {
    const g = getter(row, cols)
    const typeRaw = toStr(g('fdp_type'))
    const fdp_type = typeRaw ? typeRaw.toUpperCase() : null
    const fdp_seq = toStr(g('fdp_seq'))
    if (!fdp_type && !fdp_seq) continue
    const allocation_plan_date = toDate(g('allocation_plan_date'))
    const chassisRaw = toStr(g('chassis_no'))
    const chassis_no = chassisRaw ? chassisRaw.toUpperCase() : null
    out.push({
      alloc_key: `${fdp_type ?? ''}:${fdp_seq ?? ''}:${allocation_plan_date ?? ''}:${chassis_no ?? '-'}`,
      fdp_type,
      fdp_seq,
      allocation_plan_date,
      allocation_date: toDate(g('allocation_date')),
      payment_due_date: toDate(g('payment_due_date')),
      sdp_date: toDate(g('sdp_date')),
      di_date: toDate(g('di_date')),
      model_code: toStr(g('model_code')),
      chassis_no,
      colour: toStr(g('colour')),
      rco_no: toStr(g('rco_no')),
      reserved: toBool(g('reserved')),
      remarks: toStr(g('remarks')),
      opt_accy: toStr(g('opt_accy'))?.toUpperCase() ?? null,
    })
  }
  return dedupe(out, (r) => r.alloc_key)
}

// ---------------------------------------------------------------------------
// TSS — the portal's prepaid service package report (one row = one package sold)
// ---------------------------------------------------------------------------

const TSS_COLS: ColSpec[] = [
  { key: 'or_date', names: ['OR Date'], required: true },
  { key: 'or_no', names: ['OR No', 'OR No.'] },
  { key: 'customer_name', names: ['Customer Name'], required: true },
  { key: 'model', names: ['Model'] },
  { key: 'model_code', names: ['Model Code'] },
  { key: 'reg_no', names: ['Reg No', 'Reg No.'] },
  { key: 'reg_year', names: ['Reg Year'] },
  { key: 'chassis_no', names: ['Chassis No', 'Chassis No.'], required: true },
  { key: 'promo_amt', names: ['Total VSG Promo Amt (Incl Tax)'] },
  { key: 'total_amt', names: ['Total Amt (Incl Tax)'] },
  { key: 'issued_by', names: ['OR Issued By'] },
  { key: 'payment_type', names: ['Payment Type'] },
  { key: 'valid_from', names: ['Prepaid Effective From Date'] },
  { key: 'valid_till', names: ['Prepaid Effective Till Date'] },
]

export function parseTss(buf: Bin): TssPackage[] {
  const grid = readWorkbookGrid(buf)
  let byHeader: TssPackage[] = []
  try {
    byHeader = parseTssByHeader(grid)
  } catch {
    /* fall through to the shape-based reader */
  }
  if (byHeader.length) return byHeader
  const loose = parseTssByShape(grid)
  if (loose.length) return loose
  // Nothing readable: describe the layout (cell kinds only, no customer data) for debugging.
  const sig = (row: Cell[]) => row.map(c => (c == null ? '_' : typeof c === 'number' ? '#' : /^\s*\d{1,2}\/\d{1,2}\/\d{4}/.test(String(c)) ? 'D' : VIN.test(String(c).trim()) ? 'V' : 's')).join('')
  const sample = grid.filter(r => r && !isBlank(r)).slice(0, 8).map(sig).join(' / ')
  throw new Error(`no packages found (${grid.length} rows; layout: ${sample})`)
}

const VIN = /^[A-HJ-NPR-Z0-9]{17}$/
const OR_NO = /^\d{3}M\d{4,}$/
const MODEL_CODE = /^[A-Z0-9]{3,}[A-Z]-[A-Z0-9]{4,}$/

/** A date cell: "dd/mm/yyyy" text or an Excel serial in a sane range (amounts never qualify). */
function cellDate(c: Cell): string | null {
  if (typeof c === 'number') return c > 40000 && c < 60000 ? toDate(c) : null
  const s = toStr(c)
  return s && /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/.test(s) ? toDate(s) : null
}

/** Crystal exports can put data in different columns from the headings, so read each row
 *  by the shape of its values: chassis (17-char VIN), OR no. (331M…), model code (…R-…),
 *  dates in order OR date → valid from → valid till, amounts between chassis and seller. */
function parseTssByShape(grid: Grid): TssPackage[] {
  const out = new Map<string, TssPackage>()
  for (const raw of grid) {
    if (!raw || isBlank(raw) || isEndOfReport(raw)) continue
    const row = raw.map(c => (typeof c === 'string' ? c.trim() : c))
    const vi = row.findIndex(c => typeof c === 'string' && VIN.test(c))
    if (vi < 0) continue
    // Dates by position: OR date is the first; before the chassis there may be the
    // registration (Reg Year — often a full date shown as just the year); after the
    // chassis come Prepaid Effective From → Till.
    const dateAt = row.map(cellDate)
    const idx = dateAt.map((d, i) => (d ? i : -1)).filter(i => i >= 0)
    if (!idx.length) continue
    const orIdx = idx[0]
    const after = idx.filter(i => i > vi).map(i => dateAt[i]!)
    const regIdx = idx.find(i => i > orIdx && i < vi)
    const chassis = row[vi] as string
    const orNo = (row.find(c => typeof c === 'string' && OR_NO.test(c)) as string | undefined) ?? null
    const modelCode = (row.find(c => typeof c === 'string' && MODEL_CODE.test(c)) as string | undefined) ?? null
    const mi = modelCode ? row.indexOf(modelCode) : -1
    // Seller: "11000442 - Name" anywhere, else the first plain-name text after the chassis.
    let byIdx = row.findIndex(c => typeof c === 'string' && /^\d{5,}\s*-\s*\S/.test(c))
    if (byIdx < 0) byIdx = row.findIndex((c, i) => i > vi && typeof c === 'string' && /^[A-Za-z][A-Za-z .'@/-]{2,}$/.test(c))
    const by = byIdx >= 0 ? toStr(row[byIdx]) : null
    const m = by ? /^(\d{5,})\s*-\s*(.+)$/.exec(by) : null
    const end = byIdx > vi ? byIdx : row.length
    let amount = 0
    for (let i = vi + 1; i < end; i++) { const n = typeof row[i] === 'number' ? (row[i] as number) : toNum(row[i]); if (n != null && n < 40000) amount += n }
    // Customer name: the longest letters-only text before the model / chassis columns.
    const before = row.slice(0, mi >= 0 ? mi : vi).filter((c): c is string => typeof c === 'string' && /^[A-Za-z][A-Za-z .,'@/()-]{2,}$/.test(c))
    const customer = before.sort((a, b) => b.length - a.length)[0] ?? null
    // Reg Year: a registration date before the chassis, else a bare 4-digit year cell there.
    let regYear: number | null = regIdx != null ? Number(dateAt[regIdx]!.slice(0, 4)) : null
    if (regYear == null) {
      const yc = row.find((c, i) => i > orIdx && i < vi &&
        ((typeof c === 'number' && Number.isInteger(c) && c >= 1990 && c <= 2100) || (typeof c === 'string' && /^(19|20)\d{2}$/.test(c))))
      regYear = yc == null ? null : Number(yc)
    }
    const orDate = dateAt[orIdx]!
    const key = orNo ? `or:${orNo}` : `ch:${chassis}:${orDate}`
    out.set(key, {
      key,
      reg_year: regYear,
      or_date: orDate,
      or_no: orNo,
      customer_name: customer,
      model: mi > 0 ? toStr(row[mi - 1]) : null,
      model_code: modelCode,
      reg_no: vi > 0 ? toStr(row[vi - 1]) : null,
      chassis_no: chassis,
      amount: Math.round(amount * 100) / 100,
      issued_by_id: m ? m[1] : null,
      issued_by_name: m ? m[2].trim() : by,
      payment_type: null,
      valid_from: after.length >= 2 ? after[after.length - 2] : null,
      valid_till: after.length >= 1 ? after[after.length - 1] : null,
    })
  }
  return [...out.values()]
}

function parseTssByHeader(grid: Grid): TssPackage[] {
  const { headerIdx, cols } = locateHeader(grid, TSS_COLS, 'TSS Prepaid')
  const out = new Map<string, TssPackage>()
  for (const row of dataRows(grid, headerIdx, TSS_COLS)) {
    const g = getter(row, cols)
    const chassis = toStr(g('chassis_no'))
    const orDate = toDate(g('or_date'))
    if (!chassis || !orDate) continue
    const orNo = toStr(g('or_no'))
    // "11000442 - Wong Huey Chyun" → Toyota ID + name; some rows carry a name only.
    const by = toStr(g('issued_by'))
    const m = by ? /^(\d{5,})\s*-\s*(.+)$/.exec(by) : null
    const key = orNo ? `or:${orNo}` : `ch:${chassis}:${orDate}`
    out.set(key, {
      key,
      or_date: orDate,
      or_no: orNo,
      customer_name: toStr(g('customer_name')),
      model: toStr(g('model')),
      model_code: toStr(g('model_code')),
      reg_no: toStr(g('reg_no')),
      reg_year: toNum(g('reg_year')),
      chassis_no: chassis,
      amount: Math.round(((toNum(g('promo_amt')) ?? 0) + (toNum(g('total_amt')) ?? 0)) * 100) / 100,
      issued_by_id: m ? m[1] : null,
      issued_by_name: m ? m[2].trim() : by,
      payment_type: toStr(g('payment_type')),
      valid_from: toDate(g('valid_from')),
      valid_till: toDate(g('valid_till')),
    })
  }
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// Toyota Sales SSI survey export (Qualtrics, one row per response, clean headings).
// Only survey answers, scores, SA, car and customer NAME are read — phone, email,
// date of birth, IP address and location columns are never touched.
// ---------------------------------------------------------------------------

/** Cells → Malaysia calendar date (serials and ISO timestamps are UTC → +8h). */
function myDate(v: Cell): string | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 20000) return null
    return new Date(Math.round((v - 25569) * 86400_000) + 8 * 3600_000).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const t = Date.parse(s)
    return Number.isNaN(t) ? null : new Date(t + 8 * 3600_000).toISOString().slice(0, 10)
  }
  return toDate(s)
}

export function parseSsi(buf: Bin): SsiResponse[] {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true })
  const name = wb.SheetNames[0]
  if (!name) return []
  const rows = XLSX.utils.sheet_to_json<Record<string, Cell>>(wb.Sheets[name], { defval: null, raw: true })
  if (!rows.length) return []
  const keys = Object.keys(rows[0])
  const col = (...prefixes: string[]) => keys.find(k => prefixes.some(p => norm(k).startsWith(norm(p)))) ?? null
  const exact = (h: string) => keys.find(k => norm(k) === norm(h)) ?? null
  const C = {
    id: exact('_recordId') ?? col('Response ID'), rec: col('Recorded Date', '_recordedDate'), reg: col('Vehicle Reg Date'),
    txnDate: col('Transaction Date'), txn: col('Transaction No'), regNo: col('Registration No'), vin: exact('VIN'),
    model: col('Model Series'), type: col('Survey Type'), outlet: col('Outlet Code'), staffId: col('Staff ID'),
    staff: col('Staff Name'), cust: col('Customer Name'), ssi: col('SSI Scoring'), sa: col('SA Scoring'),
    q2: col('Q2 -'), q2g: col('Q2_NPS_GROUP'), comment: exact('Customer Comment'), commentEn: col('Customer Comment_Translated_EN'),
    sentiment: exact('Customer Comment - Sentiment'), topics: col('Customer Comment - Topic Hierarchy Level 1'),
    bad: col('Bad Data'), appeal: col('Appeal Status'),
  }
  const Q = Object.fromEntries(['q1', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'].map(q => [q, col(`${q.toUpperCase()} -`)]))
  if (!C.id || !C.ssi || !C.staffId) throw new Error('Toyota SSI: missing _recordId / SSI Scoring / Staff ID columns')
  const get = (r: Record<string, Cell>, k: string | null) => (k ? r[k] ?? null : null)
  const ans = (v: Cell) => { const s = toStr(v); if (s == null) return null; return s === '0' ? 'No' : s }
  const num = (r: Record<string, Cell>, k: string | null) => { const v = get(r, k); if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
  const out: SsiResponse[] = []
  for (const r of rows) {
    const id = toStr(get(r, C.id))
    if (!id) continue
    out.push({
      record_id: id,
      recorded_at: myDate(get(r, C.rec)),
      reg_date: myDate(get(r, C.reg)),
      txn_date: myDate(get(r, C.txnDate)),
      txn_no: toStr(get(r, C.txn)),
      reg_no: toStr(get(r, C.regNo)),
      vin: toStr(get(r, C.vin)),
      model_series: toStr(get(r, C.model)),
      survey_type: toStr(get(r, C.type)),
      outlet_code: toStr(get(r, C.outlet)),
      staff_id: toStr(get(r, C.staffId)),
      staff_name: toStr(get(r, C.staff)),
      customer_name: toStr(get(r, C.cust)),
      ssi: num(r, C.ssi),
      sa: num(r, C.sa),
      nps: num(r, C.q2),
      nps_group: toStr(get(r, C.q2g)),
      answers: Object.fromEntries(Object.entries(Q).map(([q, k]) => [q, ans(get(r, k))])),
      comment: toStr(get(r, C.comment)),
      comment_en: toStr(get(r, C.commentEn)),
      sentiment: toStr(get(r, C.sentiment)),
      topics: toStr(get(r, C.topics)),
      bad_data: toStr(get(r, C.bad)),
      appeal: toStr(get(r, C.appeal)),
    })
  }
  return out
}
