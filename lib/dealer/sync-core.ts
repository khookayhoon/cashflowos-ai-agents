// 🔒 Don't edit lightly — this writes the business data.
// The dealer-export sync: files in → dealer_* tables + Cash In + Customers rows.
// Pure of Next.js/server-only imports so the command-line script can reuse it.
//
// Safe to re-run any number of times:
//   • every table upserts on its natural key (chassis / RCO / stock key / sync_key)
//   • orders/stock/allocations missing from the LATEST export are marked inactive (not deleted)
//   • Cash In bank-disbursement status is recomputed from verified payment proofs each run
import type { SupabaseClient } from '@supabase/supabase-js'
import { detectKind, parseVehicleSales, parseSalesRegister, mergeSales, parseStm, parseStock, parseFdp } from './parse'
import type { DealerFileKind, DealerSale } from './types'
import { DISBURSEMENT_CUTOFF } from './types'

export type SyncFile = { name: string; data: Buffer | Uint8Array; modifiedTime?: string }
export type SyncSummary = {
  files: { name: string; kind: DealerFileKind | null; used: boolean; modifiedTime?: string }[]
  sales?: number
  orders?: { active: number; closed: number }
  stock?: { active: number; gone: number }
  allocations?: { active: number; gone: number }
  cashIn?: { customerPortions: number; bankDisbursements: number; bankWaiting: number }
  customers?: number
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
    for (const f of files) {
      const kind = detectKind(f.name)
      summary.files.push({ name: f.name, kind, used: false, modifiedTime: f.modifiedTime })
      if (!kind) continue
      const cur = pick.get(kind)
      if (!cur || String(f.modifiedTime ?? f.name) > String(cur.modifiedTime ?? cur.name)) pick.set(kind, f)
    }
    for (const sf of summary.files) sf.used = !!sf.kind && pick.get(sf.kind)?.name === sf.name
    const ignored = summary.files.filter(f => !f.kind).map(f => f.name)
    if (ignored.length) summary.warnings.push(`Not recognised (skipped): ${ignored.join(', ')}`)
    if (pick.size === 0) throw new Error('No dealer export files found (expected Vehicle Sales, Sales Register, STM Outstanding, TOTAL_STOCK or FDPDetails).')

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
      const proofs = await selectAll<{ chassis_no: string }>((a, b) =>
        db.from('payment_proofs').select('chassis_no').eq('kind', 'bank_disbursement').eq('status', 'verified').range(a, b))
      const { cash, waiting } = salesToRecords(allSales, new Set(proofs.map(p => p.chassis_no)))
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
      await upsertAll(db, 'dealer_orders', orders.map(o => ({ ...o, active: true, synced_at: nowISO() })), 'rco_no')
      summary.orders = { active: orders.length, closed: await deactivateMissing(db, 'dealer_orders', 'rco_no', orders.map(o => o.rco_no)) }
    }

    // ── Stock ──
    const stockFile = pick.get('total_stock')
    if (stockFile) {
      const stock = parseStock(stockFile.data)
      await upsertAll(db, 'dealer_stock', stock.map(s => ({ ...s, active: true, synced_at: nowISO() })), 'stock_key')
      summary.stock = { active: stock.length, gone: await deactivateMissing(db, 'dealer_stock', 'stock_key', stock.map(s => s.stock_key)) }
    }

    // ── Toyota allocation plan ──
    const fdpFile = pick.get('fdp_details')
    if (fdpFile) {
      const alloc = parseFdp(fdpFile.data)
      await upsertAll(db, 'dealer_allocations', alloc.map(a => ({ ...a, active: true, synced_at: nowISO() })), 'alloc_key')
      summary.allocations = { active: alloc.length, gone: await deactivateMissing(db, 'dealer_allocations', 'alloc_key', alloc.map(a => a.alloc_key)) }
    }

    if (run) await db.from('sync_runs').update({ finished_at: nowISO(), ok: true, summary }).eq('id', run.id)
    return summary
  } catch (e: any) {
    if (run) await db.from('sync_runs').update({ finished_at: nowISO(), ok: false, summary, error: String(e?.message ?? e) }).eq('id', run.id)
    throw e
  }
}
