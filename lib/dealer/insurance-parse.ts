// Toyota insurance reports (3-in-1.net Vehicle Sales Reports, saved as "CrystalReportViewer - ….xls"):
//   VD120R1 "New Insurance Retention For Month Ending <Month> <Year>"  — 1st-year cover on the cars we sold.
//     Row: No · chassis · invoice no · invoice date · customer · cover note · cover date · inception · END · insurer · type
//   VD130R1 "Insurance Renewal Retention For Month Ending <Month> <Year>" — policies renewed through us.
//     Row: No · reg no · old cover note · old cover date · customer · new cover note · date · inception · END · insurer · type · handler
// The header labels don't line up with the data (Crystal merges cells), so rows are read from their
// values: the LAST date in the row is the End Date (= expiry = the renewal target month), and the
// cells around it are fixed relative to it. Blank cells are dropped first (old cover note can be blank).
// Pure — no I/O. Customer data is name only.
import * as XLSX from 'xlsx'
import { toDate, toStr } from './parse'

export type InsReport = 'first' | 'renewal'
export type InsPolicy = {
  policy_key: string
  report: InsReport
  report_month: string | null
  chassis_no: string | null
  reg_no: string | null
  invoice_no: string | null
  invoice_date: string | null
  customer_name: string | null
  prev_cover_note: string | null
  cover_note: string | null
  inception_date: string | null
  end_date: string
  insurer: string | null
  cover_type: string | null
  handler: string | null
}
export type InsFile = { report: InsReport; month: string | null; policies: InsPolicy[]; skipped: number }

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// A real policy date (a number cell like a premium must not pass as an Excel date).
const dt = (v: unknown) => { const d = toDate(v); return d && d >= '2000' && d < '2100' ? d : null }
const key = (s: string | null) => (s ?? '').toUpperCase().replace(/\s+/g, '')

function grid(buf: Buffer | Uint8Array): unknown[][] {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true })
  const name = wb.SheetNames[0]
  if (!name) return []
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false })
}

/** Which insurance report this workbook is (null = not one). */
export function insuranceReportOf(rows: unknown[][]): { report: InsReport; month: string | null } | null {
  const head = rows.slice(0, 20).map(r => r.map(c => (c == null ? '' : String(c))).join(' ')).join(' | ')
  const report: InsReport | null = /VD130R1|Insurance\s+Renewal\s+Retention/i.test(head) ? 'renewal'
    : /VD120R1|New\s+Insurance\s+Retention/i.test(head) ? 'first' : null
  if (!report) return null
  const m = new RegExp(`Month\\s+Ending\\W+(${MONTHS.join('|')})\\W+(\\d{4})`, 'i').exec(head)
  const month = m ? `${m[2]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}` : null
  return { report, month }
}

export function parseInsurance(buf: Buffer | Uint8Array): InsFile | null {
  let rows: unknown[][]
  try { rows = grid(buf) } catch { return null }
  const kind = insuranceReportOf(rows)
  if (!kind) return null
  const out = new Map<string, InsPolicy>()
  let skipped = 0
  for (const raw of rows) {
    const c = raw.filter(v => toStr(v) !== null)
    if (c.length < 7) continue
    const no = toStr(c[0])
    if (!no || !/^\d+$/.test(no.replace(/\.0+$/, ''))) continue
    // The End Date is the last date in the row.
    let e = -1
    for (let i = c.length - 1; i >= 2; i--) if (dt(c[i])) { e = i; break }
    const end = e >= 0 ? dt(c[e]) : null
    const inception = e >= 1 ? dt(c[e - 1]) : null
    if (!end || !inception || e < 6) { skipped++; continue }
    const id = toStr(c[1])
    if (!id) { skipped++; continue }
    const customer = toStr(c[e - 4])
    const coverNote = toStr(c[e - 3])
    const after = (n: number) => (e + n < c.length ? toStr(c[e + n]) : null)
    const p: InsPolicy = kind.report === 'first'
      ? {
          policy_key: `1:${key(id)}:${end}`, report: 'first', report_month: kind.month,
          chassis_no: key(id), reg_no: null,
          invoice_no: e - 4 > 2 ? toStr(c[2]) : null, invoice_date: e - 4 > 3 ? dt(c[3]) : null,
          customer_name: customer, prev_cover_note: null, cover_note: coverNote,
          inception_date: inception, end_date: end, insurer: after(1), cover_type: after(2), handler: null,
        }
      : {
          policy_key: `R:${key(id)}:${end}`, report: 'renewal', report_month: kind.month,
          chassis_no: null, reg_no: key(id), invoice_no: null, invoice_date: null,
          customer_name: customer, prev_cover_note: e - 4 > 2 ? toStr(c[2]) : null, cover_note: coverNote,
          inception_date: inception, end_date: end, insurer: after(1), cover_type: after(2), handler: after(3),
        }
    out.set(p.policy_key, p)
  }
  return { report: kind.report, month: kind.month, policies: [...out.values()], skipped }
}
