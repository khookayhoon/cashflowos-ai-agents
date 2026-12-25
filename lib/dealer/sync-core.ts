// 🔒 Don't edit lightly — this writes the business data.
// The dealer-export sync: files in → dealer_* tables + Cash In + Customers rows.
// Pure of Next.js/server-only imports so the command-line script can reuse it.
//
// Safe to re-run any number of times:
//   • every table upserts on its natural key (chassis / RCO / stock key / sync_key)
//   • orders/stock/allocations missing from the LATEST export are marked inactive (not deleted)
//   • Cash In bank-disbursement status is recomputed from verified payment proofs each run
import type { SupabaseClient } from '@supabase/supabase-js'
import { detectKind, parseVehicleSales, parseSalesRegister, mergeSales, parseStm, parseStock, parseFdp, parseTss, parseSsi } from './parse'
import type { DealerFileKind, DealerSale, TssPackage, SsiResponse } from './types'
import { DISBURSEMENT_CUTOFF } from './types'
import { detectRefKind, parseMasterReference, parseTargets, parseFdpPlan } from './reference'
import { isSalesTeamExtra, type TssFlag, type TssTeam } from './tss-rules'

export type SyncFile = { name: string; data: Buffer | Uint8Array; modifiedTime?: string }
export type SyncSummary = {
  obsolete?: { id: string; name: string; modifiedTime: string }[] // Drive files no longer needed (Update button trashes them)
  files: { name: string; kind: string | null; used: boolean; modifiedTime?: string }[]
  reference?: { advisors: number; models: number; outlets?: number } 
  targets?: { sa: number; outlet: number; oap: number; model?: number; commRates?: number }
  fdpPlan?: number
  sales?: number
  orders?: { active: number; closed: number; cancelled?: number }
  stock?: { active: number; gone: number }
  allocations?: { active: number; gone: number }
  cashIn?: { customerPortions: number; bankDisbursements: number; bankWaiting: number }
  customers?: number
  ssi?: { exports: number; responses: number; latest: string | null; unmatchedStaff: number }
  tss?: { packages: number; salesTeam: number; serviceTeam: number; notCounted: number; regNoMismatch: number }
  insurance?: { read: number; policies: number; months: string[] } // Toyota insurance reports read this run
  warnings: string[]
}

const CHUNK = 500
const nowISO = () => new Date().toISOString()

async function upsertAll(db: SupabaseClient, table: string, rows: any[], onConflict: string) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
}

async function selectAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

// Mark rows whose key is NOT in the latest export as inactive (keeps history).
async function deactivateMissing(db: SupabaseClient, table: string, keyCol: string, keys: string[]): Promise<number> {
  const existing = await selectAll<any>((a, b) => db.from(table).select(keyCol).eq('active', true).range(a, b))
  const keep = new Set(keys)
  const gone = existing.map(r => r[keyCol] as string).filter(k => !keep.has(k))
  for (let i = 0; i < gone.length; i += 200) {
    const { error } = await db.from(table).update({ active: false, synced_at: nowISO() }).in(keyCol, gone.slice(i, i + 200))
    if (error) throw new Error(`${table} deactivate: ${error.message}`)
  }
  return gone.length
}

// A booking that leaves the STM Outstanding export was either invoiced (a sale with that
// RCO number exists) or cancelled. Recorded with the day it left (Malaysia time), from 13 Dec 2026.
// Bookings marked cancelled are re-checked every sync and flipped to invoiced if a sale turns up later.
async function closeMissingOrders(db: SupabaseClient, keys: string[]): Promise<{ closed: number; cancelled: number }> {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const keep = new Set(keys)
  const openRows = await selectAll<{ rco_no: string }>((a, b) => db.from('dealer_orders').select('rco_no').eq('active', true).order('rco_no').range(a, b))
  const gone = openRows.map(r => r.rco_no).filter(k => !keep.has(k))
  const cancelledRows = await selectAll<{ rco_no: string }>((a, b) => db.from('dealer_orders').select('rco_no').eq('closed_reason', 'cancelled').order('rco_no').range(a, b))
  const recheck = cancelledRows.map(r => r.rco_no).filter(k => !keep.has(k))
  const sold = new Set<string>()
  const ask = [...gone, ...recheck]
  for (let i = 0; i < ask.length; i += 200) {
    const { data, error } = await db.from('dealer_sales').select('rco_no').in('rco_no', ask.slice(i, i + 200))
    if (error) throw new Error(`dealer_sales lookup: ${error.message}`)
    for (const r of data ?? []) if (r.rco_no) sold.add(String(r.rco_no).toUpperCase())
  }
  const set = async (list: string[], patch: Record<string, unknown>) => {
    for (let i = 0; i < list.length; i += 200) {
      const { error } = await db.from('dealer_orders').update({ ...patch, synced_at: nowISO() }).in('rco_no', list.slice(i, i + 200))
      if (error) throw new Error(`dealer_orders close: ${error.message}`)
    }
  }
  const goneSold = gone.filter(k => sold.has(k.toUpperCase()))
  const goneCancelled = gone.filter(k => !sold.has(k.toUpperCase()))
  await set(goneSold, { active: false, closed_reason: 'invoiced', closed_at: today })
  await set(goneCancelled, { active: false, closed_reason: 'cancelled', closed_at: today })
  await set(recheck.filter(k => sold.has(k.toUpperCase())), { closed_reason: 'invoiced' }) // keeps closed_at
  return { closed: gone.length, cancelled: goneCancelled.length }
}

// Delete rows whose key is no longer in the sheet (reference tables only).
async function removeMissing(db: SupabaseClient, table: string, keyCol: string, keys: string[]) {
  const existing = await selectAll<any>((a, b) => db.from(table).select(keyCol).order(keyCol).range(a, b))
  const keep = new Set(keys)
  const gone = existing.map(r => r[keyCol] as string).filter(k => !keep.has(k))
  for (let i = 0; i < gone.length; i += 200) await db.from(table).delete().in(keyCol, gone.slice(i, i + 200))
}
async function removeMissingYear(db: SupabaseClient, table: string, year: number, cols: string[], keys: (string | number)[][]) {
  const existing = await selectAll<any>((a, b) => db.from(table).select(cols.join(',')).eq('year', year).order(cols[0]).range(a, b))
  const keep = new Set(keys.map(k => k.join('|')))
  for (const row of existing) {
    if (keep.has(cols.map(c => row[c]).join('|'))) continue
    let q: any = db.from(table).delete().eq('year', year)
    for (const c of cols) q = q.eq(c, row[c])
    await q
  }
}

const atNoonMY = (d: string | null) => (d ? `${d}T12:00:00+08:00` : nowISO())

function salesToRecords(sales: DealerSale[], verifiedBank: Set<string>) {
  const cash: any[] = []
  let waiting = 0
  for (const s of sales) {
    if (s.invoice_amount == null) continue
    const label = `${s.invoice_no ?? s.chassis_no} — ${s.model_code ?? 'vehicle'}`
    const base = { source: 'dealer-sync', chassis: s.chassis_no, invoice_no: s.invoice_no, customer: s.customer_name, advisor: s.advisor_name, model: s.model_code }
    const hp = Number(s.hp_amount || 0)
    const customerPart = Math.max(0, Number(s.invoice_amount) - hp)
    if (customerPart > 0) {
      cash.push({
        sync_key: `sale:${s.chassis_no}`, category: 'cash_in', status: 'paid',
        title: `${label} — customer payment`, amount: Math.round(customerPart * 100) / 100,
        due_date: s.invoice_date, created_at: atNoonMY(s.invoice_date), notes: null,
        meta: { ...base, kind: 'customer_portion' },
      })
    }
    if (hp > 0) {
      const received = (s.invoice_date != null && s.invoice_date < DISBURSEMENT_CUTOFF) || verifiedBank.has(s.chassis_no)
      if (!received) waiting++
      cash.push({
        sync_key: `bank:${s.chassis_no}`, category: 'cash_in', status: received ? 'paid' : 'waiting',
        title: `${label} — bank disbursement${s.bank_code ? ` (${s.bank_code})` : ''}`, amount: hp,
        // no due_date on purpose: the overdue chaser must never message customers about bank money
        due_date: null, created_at: atNoonMY(s.invoice_date), notes: null,
        meta: { ...base, kind: 'bank_disbursement', bank: s.bank_code, assumed_received: received && !verifiedBank.has(s.chassis_no) },
      })
    }
  }
  return { cash, waiting }
}

function salesToCustomers(sales: DealerSale[]) {
  const by = new Map<string, DealerSale[]>()
  for (const s of sales) {
    const key = s.customer_ref || (s.customer_name ? `name:${s.customer_name.toUpperCase()}` : null)
    if (!key) continue
    by.set(key, [...(by.get(key) ?? []), s])
  }
  const rows: any[] = []
  for (const [key, list] of by) {
    list.sort((a, b) => String(a.invoice_date).localeCompare(String(b.invoice_date)))
    const last = list[list.length - 1]
    rows.push({
      sync_key: `cust:${key}`, category: 'customer', status: 'active', amount: 0,
      title: last.customer_name ?? 'Customer', due_date: null, notes: null,
      created_at: atNoonMY(list[0].invoice_date),
      meta: {
        source: 'dealer-sync', customer: last.customer_name, advisor: last.advisor_name,
        cars: list.length, models: [...new Set(list.map(s => s.model_code).filter(Boolean))].join(', '),
        last_touch: last.invoice_date, last_contact: last.invoice_date,
        next: null,
      },
    })
  }
  return rows
}

export async function runDealerSync(db: SupabaseClient, files: SyncFile[], opts: { trigger: string; by?: string }): Promise<SyncSummary> {
  const summary: SyncSummary = { files: [], warnings: [] }
  const { data: run } = await db.from('sync_runs').insert({ trigger: opts.trigger, triggered_by: opts.by ?? null }).select('id').single()
  try {
    // Newest file per kind wins.
    const pick = new Map<DealerFileKind, SyncFile>()
    const refPick = new Map<string, SyncFile>()
    for (const f of files) {
      const ref = detectRefKind(f.name)
      if (ref) {
        summary.files.push({ name: f.name, kind: ref, used: false, modifiedTime: f.modifiedTime })
        const cur = refPick.get(ref)
        if (!cur || String(f.modifiedTime ?? f.name) > String(cur.modifiedTime ?? cur.name)) refPick.set(ref, f)
        continue
      }
      const kind = detectKind(f.name)
      summary.files.push({ name: f.name, kind, used: false, modifiedTime: f.modifiedTime })
      if (!kind) continue
      const cur = pick.get(kind)
      if (!cur || String(f.modifiedTime ?? f.name) > String(cur.modifiedTime ?? cur.name)) pick.set(kind, f)
    }
    for (const sf of summary.files) sf.used = !!sf.kind && ((pick.get(sf.kind as DealerFileKind) ?? refPick.get(sf.kind))?.name === sf.name)
    // (FDPDetails: several files may be used — one per allocation month; set below.)
    const ignored = summary.files.filter(f => !f.kind).map(f => f.name)
    if (ignored.length) summary.warnings.push(`Not recognised (skipped): ${ignored.join(', ')}`)
    if (pick.size === 0 && refPick.size === 0) throw new Error('No dealer export files found (expected Vehicle Sales, Sales Register, STM Outstanding, TOTAL_STOCK, FDPDetails, the TSS prepaid report or Toyota SSI).')

    // ── Master Reference (advisors + model codes) — the sheet is the source of truth ──
    const refFile = refPick.get('master_reference')
    if (refFile) {
      const ref = parseMasterReference(refFile.data)
      await upsertAll(db, 'dealer_advisors', ref.advisors.map(a => ({ ...a, synced_at: nowISO() })), 'short_name')
      await upsertAll(db, 'model_codes', ref.models.map(m => ({ ...m, synced_at: nowISO() })), 'model_code')
      await removeMissing(db, 'dealer_advisors', 'short_name', ref.advisors.map(a => a.short_name))
      await removeMissing(db, 'model_codes', 'model_code', ref.models.map(m => m.model_code))
      if (ref.hasOutletsTab) {
        await upsertAll(db, 'outlets', ref.outlets.map(o => ({ ...o, synced_at: nowISO() })), 'outlet_code')
        await removeMissing(db, 'outlets', 'outlet_code', ref.outlets.map(o => o.outlet_code))
      }
      summary.reference = { advisors: ref.advisors.length, models: ref.models.length, outlets: ref.outlets.length }
    }

    // ── Owner's "FDP N" working sheet → Type / Month / From on the Stock tab ──
    const planFile = refPick.get('fdp_plan')
    if (planFile) {
      const plan = parseFdpPlan(planFile.data)
      if (plan.length) {
        await upsertAll(db, 'fdp_plan', plan.map(p => ({ ...p, synced_at: nowISO() })), 'plan_key')
        await removeMissing(db, 'fdp_plan', 'plan_key', plan.map(p => p.plan_key))
      } else summary.warnings.push(`${planFile.name}: no "FDP N" tab with an In / Seq# header found.`)
      summary.fdpPlan = plan.length
    }

    // ── Targets & Commitments ──
    const tgtFile = refPick.get('targets')
    if (tgtFile) {
      const t = parseTargets(tgtFile.data)
      await upsertAll(db, 'sa_targets', t.sa.map(r => ({ ...r, synced_at: nowISO() })), 'year,month,short_name')
      // Toyota sales/order targets need two columns added once (supabase/outlet-toyota.sql). Until then,
      // save the Hiewa targets without them instead of failing the whole sync.
      const outletRows = t.outlet.map(r => ({ ...r, synced_at: nowISO() }))
      try {
        await upsertAll(db, 'outlet_targets', outletRows, 'year,month')
      } catch (e: any) {
        if (!/toyota_/.test(String(e?.message))) throw e
        await upsertAll(db, 'outlet_targets', outletRows.map(({ toyota_sales, toyota_orders, ...r }) => r), 'year,month')
        if (t.outlet.some(r => r.toyota_sales != null || r.toyota_orders != null)) summary.warnings.push('Toyota Sales / Toyota Order targets were not saved — run supabase/outlet-toyota.sql in Supabase once.')
      }
      await upsertAll(db, 'oap_targets', t.oap.map(r => ({ ...r, synced_at: nowISO() })), 'year,model')
      if (t.model.length) await upsertAll(db, 'model_targets', t.model.map(r => ({ ...r, synced_at: nowISO() })), 'year,month,model_group')
      // rows removed from the sheet are removed here too (per year present in the sheet)
      for (const year of new Set([...t.sa, ...t.outlet, ...t.oap].map(r => r.year))) {
        await removeMissingYear(db, 'sa_targets', year, ['month', 'short_name'], t.sa.filter(r => r.year === year).map(r => [r.month, r.short_name]))
        await removeMissingYear(db, 'outlet_targets', year, ['month'], t.outlet.filter(r => r.year === year).map(r => [r.month]))
        await removeMissingYear(db, 'oap_targets', year, ['model'], t.oap.filter(r => r.year === year).map(r => [r.model]))
        if (t.model.length) await removeMissingYear(db, 'model_targets', year, ['month', 'model_group'], t.model.filter(r => r.year === year).map(r => [r.month, r.model_group]))
      }
      // Commission rates / tiers / rules (one record, replaced on every sync).
      if (t.comm) {
        await upsertAll(db, 'records', [{ sync_key: 'comm_config', category: 'comm_config', title: 'Commission set-up', status: 'active', amount: 0, meta: { ...t.comm, synced_at: nowISO() } }], 'sync_key')
      }
      summary.targets = { sa: t.sa.length, outlet: t.outlet.length, oap: t.oap.length, model: t.model.length, commRates: t.comm?.rates.length ?? 0 }
    }

    // ── Sales → dealer_sales + Cash In + Customers ──
    const vsFile = pick.get('vehicle_sales')
    const regFile = pick.get('sales_register')
    if (vsFile) {
      const vs = parseVehicleSales(vsFile.data)
      const reg = regFile ? parseSalesRegister(regFile.data) : []
      if (!regFile) summary.warnings.push('No Sales Register file — invoice numbers, banks and advisor names may be missing.')
      const sales = mergeSales(vs, reg)
      await upsertAll(db, 'dealer_sales', sales.map(s => ({ ...s, synced_at: nowISO() })), 'chassis_no')
      summary.sales = sales.length

      // All sales in the DB (not just this file) drive Cash In + Customers, so old years stay.
      const allSales = await selectAll<DealerSale>((a, b) => db.from('dealer_sales').select('*').range(a, b))
      const proofs = await selectAll<{ id: number; chassis_no: string; received_date: string | null }>((a, b) =>
        db.from('payment_proofs').select('id,chassis_no,received_date').eq('kind', 'bank_disbursement').eq('status', 'verified').order('id').range(a, b))
      const { cash, waiting } = salesToRecords(allSales, new Set(proofs.map(p => p.chassis_no)))
      // Keep what the verify step recorded (proof id, received date, receipt no.) — the receipt lives on
      // the car's disbursement-steps record ('disb:<chassis>'), which the sync never rewrites.
      const proofBy = new Map(proofs.map(p => [p.chassis_no, p]))
      const disb = await selectAll<{ meta: any }>((a, b) => db.from('records').select('meta').eq('category', 'disb').order('id').range(a, b))
      const receiptBy = new Map(disb.map(d => [String(d.meta?.chassis), d.meta]))
      for (const c of cash) {
        if (c.meta.kind !== 'bank_disbursement') continue
        const p = proofBy.get(c.meta.chassis)
        if (!p) continue
        const d = receiptBy.get(c.meta.chassis)
        c.meta = { ...c.meta, verified_proof_id: p.id, received_date: p.received_date, receipt_no: d?.receipt_no ?? null, receipt_by: d?.receipt_by ?? null }
      }
      await upsertAll(db, 'records', cash, 'sync_key')
      const customers = salesToCustomers(allSales)
      await upsertAll(db, 'records', customers, 'sync_key')
      summary.cashIn = { customerPortions: cash.filter(c => c.meta.kind === 'customer_portion').length, bankDisbursements: cash.filter(c => c.meta.kind === 'bank_disbursement').length, bankWaiting: waiting }
      summary.customers = customers.length
    } else if (regFile) {
      summary.warnings.push('Sales Register found without Vehicle Sales Report — sales not updated (both are needed).')
    }

    // ── Orders ──
    const stmFile = pick.get('stm_outstanding')
    if (stmFile) {
      const orders = parseStm(stmFile.data)
      // still open → clear any earlier close mark (e.g. a booking that reappears)
      await upsertAll(db, 'dealer_orders', orders.map(o => ({ ...o, active: true, closed_reason: null, closed_at: null, synced_at: nowISO() })), 'rco_no')
      const c = await closeMissingOrders(db, orders.map(o => o.rco_no))
      summary.orders = { active: orders.length, closed: c.closed, cancelled: c.cancelled }
    }

    // ── Stock ──
    const stockFile = pick.get('total_stock')
    if (stockFile) {
      const stock = parseStock(stockFile.data)
      await upsertAll(db, 'dealer_stock', stock.map(s => ({ ...s, active: true, synced_at: nowISO() })), 'stock_key')
      summary.stock = { active: stock.length, gone: await deactivateMissing(db, 'dealer_stock', 'stock_key', stock.map(s => s.stock_key)) }
    }

    // ── Toyota allocation plan ──
    // Toyota sends one FDPDetails per month (this month, then next month's when it's ready).
    // For each allocation month, the newest file that has that month wins — so dropping next
    // month's file never wipes this month's allocation.
    const fdpFiles = files.filter(x => detectKind(x.name) === 'fdp_details')
      .sort((a, b) => String(b.modifiedTime ?? b.name).localeCompare(String(a.modifiedTime ?? a.name)))
    if (fdpFiles.length) {
      // A file's FDP month = the plan month most of its rows fall in. Next month's file can hold a few
      // cars planned at the end of this month (owner, 25 Dec 2026: 3 of Jan 2027's 71 come in Dec) —
      // those must not replace this month's own file. So: the newest file of each FDP month wins, and
      // all its rows are used (including its few rows planned in another month).
      const byMonth = new Map<string, { file: string; rows: ReturnType<typeof parseFdp> }>()
      for (const ff of fdpFiles) {
        const rows = parseFdp(ff.data)
        const count = new Map<string, number>()
        for (const r of rows) { const m = (r.allocation_plan_date ?? '').slice(0, 7) || 'none'; count.set(m, (count.get(m) ?? 0) + 1) }
        const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
        if (main && !byMonth.has(main)) byMonth.set(main, { file: ff.name, rows })
      }
      const usedFdp = new Set([...byMonth.values()].map(v => v.file))
      for (const sf of summary.files) if (sf.kind === 'fdp_details') sf.used = usedFdp.has(sf.name)
      // Newest file first, so a car in two files keeps the newer row.
      const seenAlloc = new Set<string>()
      const alloc = [...byMonth.values()].flatMap(v => v.rows).filter(a => !seenAlloc.has(a.alloc_key) && (seenAlloc.add(a.alloc_key), true))
      await upsertAll(db, 'dealer_allocations', alloc.map(a => ({ ...a, active: true, synced_at: nowISO() })), 'alloc_key')
      summary.allocations = { active: alloc.length, gone: await deactivateMissing(db, 'dealer_allocations', 'alloc_key', alloc.map(a => a.alloc_key)) }
    }

    // ── TSS (Toyota Service Savers) prepaid packages — rules in ./tss-rules.ts ──
    //   • one `records` row per package (category 'tss'), labelled with team, reg year,
    //     cross-check flags and whether it counts
    //   • kpi_actuals 'tss' = Sales-team packages that count, per month (Dashboard card)
    //   • sa_kpi 'tss' = the same per sales advisor per month (advisor scorecards),
    //     replacing the sync's own earlier figures for the years in the file
    const tssFile = pick.get('tss_packages')
    let pk: TssPackage[] = []
    if (tssFile) {
      try {
        pk = parseTss(tssFile.data)
      } catch (e: any) {
        summary.warnings.push(`${tssFile.name}: ${e?.message ?? e} — TSS not updated.`)
      }
    }
    if (tssFile && pk.length) {
      const advs = await selectAll<{ short_name: string; full_name: string | null; toyota_id: string | null }>((a, b) =>
        db.from('dealer_advisors').select('short_name,full_name,toyota_id').order('short_name').range(a, b))
      const byId = new Map(advs.filter(a => a.toyota_id).map(a => [String(a.toyota_id).trim(), a.short_name]))
      const byName = new Map(advs.filter(a => a.full_name).map(a => [a.full_name!.trim().toUpperCase(), a.short_name]))
      const shortOf = (p: TssPackage) =>
        (p.issued_by_id && byId.get(p.issued_by_id)) || (p.issued_by_name && byName.get(p.issued_by_name.trim().toUpperCase())) || null
      const ourSales = new Map((await selectAll<{ chassis_no: string; reg_no: string | null; reg_date: string | null; advisor_name: string | null; advisor_code: string | null }>((a, b) =>
        db.from('dealer_sales').select('chassis_no,reg_no,reg_date,advisor_name,advisor_code').order('chassis_no').range(a, b))).map(s => [s.chassis_no, s]))
      const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
      const plate = (s: string | null | undefined) => String(s ?? '').replace(/\s+/g, '').toUpperCase()

      const rows = pk.map(p => {
        const issuer = shortOf(p)
        const ours = ourSales.get(p.chassis_no)
        // Blank "OR Issued By" on a car we sold: the customer bought TSS with the car, so it
        // is a Sales case for the advisor who sold the car (Owner, 15 Dec 2026 — e.g. MBW3388).
        const blankIssuer = !String(p.issued_by_name ?? '').trim()
        const team: TssTeam = issuer || isSalesTeamExtra(p.issued_by_name) || (blankIssuer && !!ours) ? 'sales' : 'service'
        // Sales staff who key in receipts for advisors (tss-rules SALES_TEAM_EXTRA): credit the
        // advisor who sold the car; for a car from another dealer the credit stays with them.
        const carAdvisor = ours ? (ours.advisor_code && byId.get(String(ours.advisor_code).trim())) || (ours.advisor_name && byName.get(ours.advisor_name.trim().toUpperCase())) || null : null
        const viaStaff = !issuer && team === 'sales' && !!carAdvisor // keyed in by sales staff, or blank issuer
        const short = issuer ?? (viaStaff ? carAdvisor : null)
        const credit = short ?? p.issued_by_name ?? null
        const creditFull = viaStaff ? ours!.advisor_name : p.issued_by_name
        const keyedBy = viaStaff ? (p.issued_by_name || '(blank in report)') : null
        const ourRegYear = ours?.reg_date ? Number(ours.reg_date.slice(0, 4)) : null
        const regYear = p.reg_year ?? ourRegYear
        const flags: TssFlag[] = []
        if (ours && ours.reg_no && p.reg_no && plate(ours.reg_no) !== plate(p.reg_no)) flags.push('reg_no_mismatch')
        if (regYear == null) flags.push('reg_year_unknown')
        else if (regYear !== Number(p.or_date.slice(0, 4))) flags.push('reg_year_other')
        // Same-registration-year rule applies to the Sales team only; Service-team packages
        // on older cars are normal service cases and always count (for Service).
        const counts = team === 'service' || (!flags.includes('reg_year_other') && !flags.includes('reg_year_unknown'))
        // Month a Sales package counts in = the month the CAR was registered (our sales record);
        // Service packages, and cars we have no registration date for, use the paid (OR) date.
        const countDate = team === 'sales' && ours?.reg_date ? ours.reg_date : p.or_date
        return { p, short, team, credit, creditFull, keyedBy, ours: !!ours, regYear, ourRegYear, flags, counts, countDate }
      })

      const recs = rows.map(({ p, short, team, credit, creditFull, keyedBy, ours, regYear, ourRegYear, flags, counts, countDate }) => ({
        sync_key: `tss:${p.key}`, category: 'tss',
        status: p.valid_till && p.valid_till < today ? 'expired' : 'active',
        title: `${p.model_code ?? p.model ?? 'Vehicle'} — ${p.reg_no ?? p.chassis_no}`,
        amount: p.amount, due_date: p.valid_till, created_at: atNoonMY(p.or_date), notes: null,
        meta: {
          source: 'dealer-sync', customer: p.customer_name, advisor: credit, advisor_short: short,
          advisor_full: creditFull, issued_by: p.issued_by_name, keyed_by: keyedBy, team, counts, count_date: countDate, flags, reg_year: regYear, report_reg_year: p.reg_year,
          our_reg_year: ourRegYear, car_sold_by_us: ours,
          or_no: p.or_no, or_date: p.or_date, chassis: p.chassis_no, reg_no: p.reg_no,
          model: p.model, model_code: p.model_code, valid_from: p.valid_from, valid_till: p.valid_till, payment_type: p.payment_type,
        },
      }))
      await upsertAll(db, 'records', recs, 'sync_key')

      const years = [...new Set(rows.flatMap(r => [Number(r.p.or_date.slice(0, 4)), Number(r.countDate.slice(0, 4))]))]
      const outlet = new Map<string, number>()
      for (const y of years) for (let m = 1; m <= 12; m++) outlet.set(`${y}-${String(m).padStart(2, '0')}`, 0)
      const perSa = new Map<string, number>()
      for (const r of rows) {
        if (!r.counts || r.team !== 'sales') continue
        const ym = r.countDate.slice(0, 7)
        outlet.set(ym, (outlet.get(ym) ?? 0) + 1)
        if (r.short) perSa.set(`${ym}|${r.short}`, (perSa.get(`${ym}|${r.short}`) ?? 0) + 1)
      }
      const ymParts = (ym: string) => ({ year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)) })
      await upsertAll(db, 'kpi_actuals', [...outlet].map(([ym, value]) => ({ ...ymParts(ym), metric: 'tss', value, source: tssFile.name, synced_at: nowISO() })), 'year,month,metric')
      for (const y of years) await db.from('sa_kpi').delete().eq('year', y).eq('metric', 'tss').eq('updated_by', 'dealer-sync')
      await upsertAll(db, 'sa_kpi', [...perSa].map(([k, value]) => {
        const [ym, short_name] = k.split('|')
        return { ...ymParts(ym), short_name, metric: 'tss', value, updated_by: 'dealer-sync', updated_at: nowISO() }
      }), 'year,month,short_name,metric')
      const sales = rows.filter(r => r.team === 'sales')
      summary.tss = {
        packages: pk.length,
        salesTeam: sales.filter(r => r.counts).length,
        serviceTeam: rows.filter(r => r.team === 'service' && r.counts).length,
        notCounted: rows.filter(r => !r.counts).length,
        regNoMismatch: rows.filter(r => r.flags.includes('reg_no_mismatch')).length,
      }
    }

    // ── Toyota Sales SSI surveys (every export kept as a dated snapshot) ──
    //   • records category 'ssi'          — one row per survey response (newest export wins)
    //   • records category 'ssi_snapshot' — one row per export: date, responses, SSI, SA, NPS
    //   • sa_kpi ssi_outlet / ssi_sa / nps — per advisor per REGISTRATION month (advisor scorecards)
    const ssiFiles = files.filter(x => detectKind(x.name) === 'ssi_survey')
    if (ssiFiles.length) {
      const parsed: { file: SyncFile; rows: SsiResponse[] }[] = []
      for (const f of ssiFiles) {
        try { parsed.push({ file: f, rows: parseSsi(f.data) }) } catch (e: any) { summary.warnings.push(`${f.name}: ${e?.message ?? e} — SSI not read.`) }
      }
      const exportedAt = (rows: SsiResponse[]) => rows.map(r => r.recorded_at ?? '').sort().pop() || null
      parsed.sort((a, b) => String(exportedAt(a.rows)).localeCompare(String(exportedAt(b.rows))))
      for (const sf of summary.files) if (sf.kind === 'ssi_survey') sf.used = parsed.some(p => p.file.name === sf.name)
      const advs = await selectAll<{ short_name: string; toyota_id: string | null; full_name: string | null }>((a, b) =>
        db.from('dealer_advisors').select('short_name,toyota_id,full_name').order('short_name').range(a, b))
      const byId = new Map(advs.filter(a => a.toyota_id).map(a => [String(a.toyota_id).trim(), a.short_name]))
      const byName = new Map(advs.filter(a => a.full_name).map(a => [a.full_name!.trim().toUpperCase(), a.short_name]))
      const shortOf = (r: SsiResponse) => (r.staff_id && byId.get(r.staff_id.trim())) || (r.staff_name && byName.get(r.staff_name.trim().toUpperCase())) || null
      const score = (rows: SsiResponse[]) => {
        const n = rows.length
        const avg = (k: 'ssi' | 'sa') => { const v = rows.map(r => r[k]).filter((x): x is number => x != null); return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100 : null }
        const p = rows.filter(r => (r.nps ?? -1) >= 9).length, d = rows.filter(r => r.nps != null && r.nps <= 6).length
        return { n, ssi: avg('ssi'), sa: avg('sa'), nps: n ? Math.round(((p - d) / n) * 10000) / 100 : null, promoters: p, passives: n - p - d, detractors: d }
      }

      // Snapshots — one per export, so the page can show "since the previous export".
      const snaps = parsed.map(({ file, rows }) => {
        const at = exportedAt(rows)
        return {
          sync_key: `ssi_snap:${at}:${rows.length}`, category: 'ssi_snapshot', status: 'snapshot',
          title: `Toyota SSI export ${at} (${rows.length} surveys)`, amount: 0, due_date: at, created_at: atNoonMY(at), notes: null,
          meta: { source: 'dealer-sync', file: file.name, exported_at: at, last_reg: rows.map(r => r.reg_date ?? '').sort().pop() || null, ...score(rows) },
        }
      })
      await upsertAll(db, 'records', snaps, 'sync_key')

      // Responses — merge all exports, newest export wins for the same survey.
      const byRec = new Map<string, SsiResponse>()
      for (const { rows } of parsed) for (const r of rows) byRec.set(r.record_id, r)
      const resp = [...byRec.values()]
      await upsertAll(db, 'records', resp.map(r => {
        const short = shortOf(r)
        return {
          sync_key: `ssi:${r.record_id}`, category: 'ssi', status: String(r.nps_group ?? '').toLowerCase() || 'answered',
          title: `${r.model_series ?? 'Vehicle'} — ${r.reg_no ?? r.vin ?? r.record_id}`, amount: 0,
          due_date: r.reg_date, created_at: atNoonMY(r.recorded_at), notes: null,
          meta: { source: 'dealer-sync', ...r, advisor: short ?? r.staff_name, advisor_short: short, customer: r.customer_name },
        }
      }), 'sync_key')

      // Per advisor per registration month → advisor scorecards (replaces the sync's own earlier figures).
      const groups = new Map<string, SsiResponse[]>()
      for (const r of resp) {
        const short = shortOf(r)
        if (!short || !r.reg_date) continue
        const k = `${r.reg_date.slice(0, 7)}|${short}`
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
      const years = [...new Set(resp.map(r => Number((r.reg_date ?? '').slice(0, 4))).filter(Boolean))]
      for (const y of years) await db.from('sa_kpi').delete().eq('year', y).in('metric', ['ssi_outlet', 'ssi_sa', 'nps']).eq('updated_by', 'dealer-sync')
      const kpiRows: any[] = []
      for (const [k, rows] of groups) {
        const [ym, short_name] = k.split('|')
        const sc = score(rows)
        const base = { year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)), short_name, updated_by: 'dealer-sync', updated_at: nowISO() }
        if (sc.ssi != null) kpiRows.push({ ...base, metric: 'ssi_outlet', value: sc.ssi })
        if (sc.sa != null) kpiRows.push({ ...base, metric: 'ssi_sa', value: sc.sa })
        if (sc.nps != null) kpiRows.push({ ...base, metric: 'nps', value: sc.nps })
      }
      await upsertAll(db, 'sa_kpi', kpiRows, 'year,month,short_name,metric')
      const latest = parsed[parsed.length - 1]
      summary.ssi = { exports: parsed.length, responses: resp.length, latest: latest ? exportedAt(latest.rows) : null, unmatchedStaff: resp.filter(r => !shortOf(r)).length }
    }

    if (run) await db.from('sync_runs').update({ finished_at: nowISO(), ok: true, summary }).eq('id', run.id)
    return summary
  } catch (e: any) {
    if (run) await db.from('sync_runs').update({ finished_at: nowISO(), ok: false, summary, error: String(e?.message ?? e) }).eq('id', run.id)
    throw e
  }
}
