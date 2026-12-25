// Insurance reports from the Drive folder → insurance_policies (Insurance Renewal tab, owner 25 Dec 2026).
// Toyota names every report "CrystalReportViewer - ….xls", and one file comes per month, so the sync
// keeps a list of the files it has already read (insurance_files) — an old file is opened once, not
// on every sync. Re-reading a file only upserts the same policies again (safe to re-run).
// Pure of Next.js imports (db passed in).
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseInsurance } from './insurance-parse'

export type InsSource = { id?: string; name: string; modifiedTime?: string; data: Buffer | Uint8Array }
export type InsCacheRow = { file_id: string; modified_time: string | null; report: string | null; report_month: string | null }
export type InsSummary = { read: number; policies: number; months: string[]; tableMissing?: boolean }

const nowISO = () => new Date().toISOString()

export async function insuranceCache(db: SupabaseClient): Promise<{ rows: InsCacheRow[]; ok: boolean }> {
  const { data, error } = await db.from('insurance_files').select('file_id,modified_time,report,report_month')
  return error ? { rows: [], ok: false } : { rows: (data ?? []) as InsCacheRow[], ok: true }
}

/** Read the given workbooks; the insurance ones go into insurance_policies. Returns what was found. */
export async function importInsurance(db: SupabaseClient, files: InsSource[]): Promise<InsSummary & { found: { id?: string; report: string; month: string | null }[] }> {
  const sum = { read: 0, policies: 0, months: [] as string[], found: [] as { id?: string; report: string; month: string | null }[] }
  const months = new Set<string>()
  for (const f of files) {
    const parsed = parseInsurance(f.data)
    const report = parsed?.report ?? 'other'
    if (parsed) {
      const rows = parsed.policies.map(p => ({ ...p, source_file: f.name, synced_at: nowISO() }))
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await db.from('insurance_policies').upsert(rows.slice(i, i + 500), { onConflict: 'policy_key' })
        if (error) throw new Error(`insurance_policies: ${error.message}`)
      }
      sum.read++
      sum.policies += rows.length
      if (parsed.month) months.add(`${parsed.report === 'first' ? '1st-yr' : 'renewal'} ${parsed.month}`)
      sum.found.push({ id: f.id, report, month: parsed.month })
    }
    if (f.id) {
      await db.from('insurance_files').upsert({
        file_id: f.id, modified_time: f.modifiedTime ?? null, name: f.name, report,
        report_month: parsed?.month ?? null, rows: parsed?.policies.length ?? 0, imported_at: nowISO(),
      }, { onConflict: 'file_id' })
    }
  }
  sum.months = [...months].sort()
  return sum
}
