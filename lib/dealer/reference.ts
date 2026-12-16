// Readers for the two owner-maintained Google Sheets in the Drive folder
// (downloaded as .xlsx): "Master Reference" and "Targets & Commitments".
// Pure functions (no Next/server-only imports). Header names are matched
// case-insensitively, so added columns or moved rows don't break anything.
import * as XLSX from 'xlsx'

export type RefKind = 'master_reference' | 'targets' | 'fdp_plan'

export function detectRefKind(fileName: string): RefKind | null {
  const n = fileName.toLowerCase()
  if (n.includes('master reference')) return 'master_reference'
  if (n.includes('targets') && n.includes('commitment')) return 'targets'
  if (/^fdp\s+n\b/i.test(fileName.trim())) return 'fdp_plan' // the owner's own "FDP N" working sheet
  return null
}

export type AdvisorRow = { short_name: string; full_name: string | null; toyota_id: string | null; joined: string | null; active: boolean; role: string | null; notes: string | null; productivity_target: number | null }
export type ModelCodeRow = { model_code: string; model: string | null; variant: string | null; fdp_code: string | null; dashboard_group: string; status: string | null; notes: string | null }
type Measures = { tss: number | null; ssi_outlet: number | null; ssi_sa: number | null; nps: number | null; ins_1st: number | null; ins_sub: number | null; updated: string | null }
export type SaTargetRow = { year: number; month: number; short_name: string; sales_target: number | null; order_commit: number | null } & Measures
// sales / orders = Hiewa's own targets; toyota_sales / toyota_orders = Toyota's targets for the outlet.
export type OutletTargetRow = { year: number; month: number; sales: number | null; orders: number | null; toyota_sales: number | null; toyota_orders: number | null } & Measures
export type OapRow = { year: number; model: string; model_group: string; oap: number | null; rap: number | null; updated: string | null }

const str = (v: unknown) => { const s = v == null ? '' : String(v).trim(); return s === '' ? null : s }
const num = (v: unknown) => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,%\s]|RM/gi, ''))
  return Number.isFinite(n) ? n : null
}
const int = (v: unknown) => { const n = num(v); return n != null && Number.isInteger(n) ? n : null }

// Find a tab (case-insensitive) and its header row (the first row containing `mustHave`).
function table(wb: XLSX.WorkBook, tab: string, mustHave: string | string[]): { idx: (name: string) => number; rows: unknown[][] } {
  const name = wb.SheetNames.find(s => s.trim().toLowerCase() === tab.toLowerCase())
  if (!name) throw new Error(`Sheet tab "${tab}" not found (tabs: ${wb.SheetNames.join(', ')})`)
  const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: true })
  const want = (Array.isArray(mustHave) ? mustHave : [mustHave]).map(x => x.toLowerCase())
  const h = all.findIndex(r => (r ?? []).some(c => want.includes(String(c ?? '').trim().toLowerCase())))
  if (h < 0) throw new Error(`Tab "${tab}": header "${want.join('" or "')}" not found`)
  const header = (all[h] ?? []).map(c => String(c ?? '').trim().toLowerCase())
  return {
    idx: (col: string) => header.indexOf(col.toLowerCase()),
    rows: all.slice(h + 1).filter(r => (r ?? []).some(c => c != null && String(c).trim() !== '')),
  }
}
const pick = (row: unknown[], i: number) => (i >= 0 ? row[i] : null)
const yesNo = (v: unknown) => /^(y|yes|true|1)$/i.test(String(v ?? '').trim())

// The owner's "FDP N" working sheet: every tab whose name starts with "FDP N" (FDP N, FDP N+1…).
// Header row has In | Month | Code | Outlet | … | Seq# | … | Chassis. One row per car.
export type FdpPlanRow = { plan_key: string; tab: string; in_type: string | null; month_label: string | null; from_code: string | null; from_outlet: string | null; seq: string | null; chassis_no: string | null
  model_code: string | null; colour: string | null; accy: string | null; status: string | null; location: string | null
  rco_no: string | null; customer: string | null; sa_name: string | null; di: string | null; model_year: string | null }
export function parseFdpPlan(buf: Buffer | Uint8Array): FdpPlanRow[] {
  const wb = XLSX.read(buf, { type: 'buffer', raw: true })
  const out: FdpPlanRow[] = []
  for (const name of wb.SheetNames.filter(n => /^fdp\s*n/i.test(n.trim()))) {
    const all = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: false })
    const h = all.findIndex(r => (r ?? []).some(c => String(c ?? '').trim().toLowerCase() === 'seq#') && (r ?? []).some(c => String(c ?? '').trim().toLowerCase() === 'in'))
    if (h < 0) continue
    const header = (all[h] ?? []).map(c => String(c ?? '').trim().toLowerCase())
    const ix = (col: string) => header.indexOf(col)
    const [iIn, iMonth, iCode, iOutlet, iSeq, iCh] = [ix('in'), ix('month'), ix('code'), ix('outlet'), ix('seq#'), ix('chassis')]
    const [iModel, iCol, iAccy, iStatus, iLoc, iRco, iCust, iSa, iDi, iYear] = [ix('model code'), ix('col'), ix('accy'), ix('status'), ix('location'), ix('rco#'), ix('customer'), ix('sa name'), ix('di'), ix('year')]
    const cell = (r: unknown[], i: number) => { const v = str(pick(r ?? [], i)); return v && v !== '-' ? v : null }
    for (const r of all.slice(h + 1)) {
      const seq = str(pick(r ?? [], iSeq)), ch = str(pick(r ?? [], iCh))?.toUpperCase() ?? null
      if (!seq && !ch) continue
      out.push({
        plan_key: `${name.trim()}|${ch ?? 'SEQ:' + seq}`, tab: name.trim(),
        in_type: str(pick(r ?? [], iIn))?.toUpperCase() ?? null, month_label: str(pick(r ?? [], iMonth)),
        from_code: str(pick(r ?? [], iCode))?.toUpperCase() ?? null, from_outlet: str(pick(r ?? [], iOutlet)),
        seq, chassis_no: ch,
        model_code: cell(r, iModel)?.toUpperCase() ?? null, colour: cell(r, iCol), accy: cell(r, iAccy), status: cell(r, iStatus),
        location: cell(r, iLoc), rco_no: cell(r, iRco)?.toUpperCase() ?? null, customer: cell(r, iCust), sa_name: cell(r, iSa),
        di: cell(r, iDi), model_year: cell(r, iYear),
      })
    }
  }
  return dedupe(out, r => r.plan_key)
}

export function parseMasterReference(buf: Buffer | Uint8Array) {
  const wb = XLSX.read(buf, { type: 'buffer', raw: true })

  const a = table(wb, 'Advisors', 'Short Name')
  const advisors: AdvisorRow[] = []
  for (const r of a.rows) {
    const short = str(pick(r, a.idx('Short Name')))
    if (!short) continue
    advisors.push({
      short_name: short,
      full_name: str(pick(r, a.idx('Full Name'))),
      toyota_id: str(pick(r, a.idx('Toyota ID'))),
      joined: str(pick(r, a.idx('Joined'))),
      active: yesNo(pick(r, a.idx('Active'))),
      role: str(pick(r, a.idx('Role'))),
      notes: str(pick(r, a.idx('Notes'))),
      productivity_target: num(pick(r, a.idx('Productivity Target'))),
    })
  }

  const m = table(wb, 'Models', 'Model Code')
  const models: ModelCodeRow[] = []
  for (const r of m.rows) {
    const code = str(pick(r, m.idx('Model Code')))?.toUpperCase()
    const group = str(pick(r, m.idx('Dashboard Group')))
    if (!code || !group) continue
    models.push({
      model_code: code, dashboard_group: group,
      model: str(pick(r, m.idx('Model'))), variant: str(pick(r, m.idx('Variant'))),
      fdp_code: str(pick(r, m.idx('FDP Code'))), status: str(pick(r, m.idx('Status'))), notes: str(pick(r, m.idx('Notes'))),
    })
  }
  // Optional "Outlets" tab: outlet code → name (for swap out / D2D out).
  const outlets: { outlet_code: string; outlet_name: string | null; note: string | null }[] = []
  if (wb.SheetNames.some(n => n.trim().toLowerCase() === 'outlets')) {
    const o = table(wb, 'Outlets', 'Outlet Code')
    for (const r of o.rows) {
      const code = str(pick(r, o.idx('Outlet Code')))?.toUpperCase()
      if (!code) continue
      outlets.push({ outlet_code: code, outlet_name: str(pick(r, o.idx('Display Name') >= 0 ? o.idx('Display Name') : o.idx('Outlet Name'))), note: str(pick(r, o.idx('Note'))) })
    }
  }
  return { advisors: dedupe(advisors, r => r.short_name.toUpperCase()), models: dedupe(models, r => r.model_code), outlets: dedupe(outlets, r => r.outlet_code), hasOutletsTab: wb.SheetNames.some(n => n.trim().toLowerCase() === 'outlets') }
}

// Commission set-up from the Targets & Commitments sheet (Comm Rates / Comm Tiers / Comm Rules tabs).
export type CommRate = { model_code: string | null; model_group: string | null; variant: string | null; base: number | null; accessories: number | null; max_discount: number | null; over_discount_pct: number | null }
export type CommTier = { from: number; to: number | null; bonus: number | null }
export type CommConfig = { rates: CommRate[]; tiers: CommTier[]; rules: Record<string, number | null> }

export type ModelTargetRow = { year: number; month: number; model_group: string; sales_target: number | null; order_target: number | null; updated: string | null }

export function parseTargets(buf: Buffer | Uint8Array) {
  const wb = XLSX.read(buf, { type: 'buffer', raw: true })
  const measures = (t: ReturnType<typeof table>, r: unknown[]): Measures => ({
    tss: num(pick(r, t.idx('TSS'))), ssi_outlet: num(pick(r, t.idx('SSI Outlet'))), ssi_sa: num(pick(r, t.idx('SSI SA'))),
    nps: num(pick(r, t.idx('NPS'))), ins_1st: num(pick(r, t.idx('1st Y'))), ins_sub: num(pick(r, t.idx('Sub Y'))),
    updated: str(pick(r, t.idx('Updated'))),
  })

  const s = table(wb, 'SA', 'Sales Target')
  const sa: SaTargetRow[] = []
  for (const r of s.rows) {
    const year = int(pick(r, s.idx('Year'))), month = int(pick(r, s.idx('Month'))), short = str(pick(r, s.idx('SA')))
    if (!year || !month || month < 1 || month > 12 || !short) continue
    sa.push({ year, month, short_name: short, sales_target: num(pick(r, s.idx('Sales Target'))), order_commit: num(pick(r, s.idx('Order Commit'))), ...measures(s, r) })
  }

  // Outlet tab: Month | Toyota Sales | Hiewa Sales | Toyota Order | Hiewa Order (+ TSS, SSI… measures).
  // Older sheets use plain "Sales" / "Order" for Hiewa's targets — still read.
  const o = table(wb, 'Outlet', ['Sales', 'Hiewa Sales', 'Hiewa Sales Target', 'Toyota Sales', 'Toyota Sales Target'])
  const col = (...names: string[]) => names.map(x => o.idx(x)).find(i => i >= 0) ?? -1
  const cHs = col('Hiewa Sales', 'Hiewa Sales Target', 'Sales'), cHo = col('Hiewa Order', 'Hiewa Order Target', 'Order')
  const cTs = col('Toyota Sales', 'Toyota Sales Target'), cTo = col('Toyota Order', 'Toyota Order Target')
  const outlet: OutletTargetRow[] = []
  for (const r of o.rows) {
    const year = int(pick(r, o.idx('Year'))), month = int(pick(r, o.idx('Month')))
    if (!year || !month || month < 1 || month > 12) continue
    outlet.push({ year, month, sales: num(pick(r, cHs)), orders: num(pick(r, cHo)), toyota_sales: num(pick(r, cTs)), toyota_orders: num(pick(r, cTo)), ...measures(o, r) })
  }

  const p = table(wb, 'OAP', 'OAP')
  const oap: OapRow[] = []
  for (const r of p.rows) {
    const year = int(pick(r, p.idx('Year'))), model = str(pick(r, p.idx('Model'))), group = str(pick(r, p.idx('Model Group')))
    if (!year || !model || !group) continue // skips the "Total" row
    oap.push({ year, model, model_group: group, oap: num(pick(r, p.idx('OAP'))), rap: num(pick(r, p.idx('RAP'))), updated: str(pick(r, p.idx('Updated'))) })
  }
  // Optional "Model" tab: monthly sales + order targets per model group.
  const model: ModelTargetRow[] = []
  if (wb.SheetNames.some(n => n.trim().toLowerCase() === 'model')) {
    const m = table(wb, 'Model', 'Model Group')
    for (const r of m.rows) {
      const year = int(pick(r, m.idx('Year'))), month = int(pick(r, m.idx('Month'))), group = str(pick(r, m.idx('Model Group')))
      if (!year || !month || month < 1 || month > 12 || !group) continue
      model.push({ year, month, model_group: group, sales_target: num(pick(r, m.idx('Sales Target'))), order_target: num(pick(r, m.idx('Order Target'))), updated: str(pick(r, m.idx('Updated'))) })
    }
  }
  // Optional commission tabs (owner, 16 Dec 2026): Comm Rates · Comm Tiers · Comm Rules.
  const has = (tab: string) => wb.SheetNames.some(n => n.trim().toLowerCase() === tab.toLowerCase())
  let comm: CommConfig | null = null
  if (has('Comm Rates')) {
    const r = table(wb, 'Comm Rates', 'Model Code')
    const rates: CommRate[] = []
    for (const row of r.rows) {
      const code = str(pick(row, r.idx('Model Code')))?.toUpperCase() ?? null
      const group = str(pick(row, r.idx('Model')))
      if (!code && !group) continue
      rates.push({
        model_code: code, model_group: group, variant: str(pick(row, r.idx('Variant'))),
        base: num(pick(row, r.idx('Base (RM)'))), accessories: num(pick(row, r.idx('Accessories (RM)'))),
        max_discount: num(pick(row, r.idx('Max Discount (RM)'))), over_discount_pct: num(pick(row, r.idx('Over-Discount Deduct %'))),
      })
    }
    const tiers: CommTier[] = []
    if (has('Comm Tiers')) {
      const t = table(wb, 'Comm Tiers', 'From Cars')
      for (const row of t.rows) {
        const from = num(pick(row, t.idx('From Cars')))
        if (from == null) continue
        tiers.push({ from, to: num(pick(row, t.idx('To Cars'))), bonus: num(pick(row, t.idx('Bonus per Car (RM)'))) })
      }
    }
    const rules: Record<string, number | null> = {}
    if (has('Comm Rules')) {
      const u = table(wb, 'Comm Rules', 'Rule')
      for (const row of u.rows) {
        const name = str(pick(row, u.idx('Rule')))
        if (name) rules[name.toLowerCase()] = num(pick(row, u.idx('RM')))
      }
    }
    comm = { rates, tiers, rules }
  }
  return {
    comm,
    model: dedupe(model, r => `${r.year}:${r.month}:${r.model_group.toLowerCase()}`),
    sa: dedupe(sa, r => `${r.year}:${r.month}:${r.short_name.toUpperCase()}`),
    outlet: dedupe(outlet, r => `${r.year}:${r.month}`),
    oap: dedupe(oap, r => `${r.year}:${r.model.toUpperCase()}`),
  }
}

function dedupe<T>(rows: T[], key: (r: T) => string): T[] {
  const m = new Map<string, T>()
  for (const r of rows) m.set(key(r), r)
  return [...m.values()]
}
