import 'server-only'
import { supabaseLong as supabase } from '@/lib/supabase'
import { downloadFile, listFolder, type DriveFile } from './drive'
import { detectKind, sniffKind, KIND_LABEL } from './parse'
import { detectRefKind } from './reference'
import { runDealerSync, type SyncFile, type SyncSummary } from './sync-core'
import { importInsurance, insuranceCache, type InsSource } from './insurance-sync'

// Pull the dealer exports from the shared Google Drive folder and import them.
// Files are recognised by name; a spreadsheet with an unhelpful name (the portal's
// "CrystalReportViewer - ….xls") is opened and recognised by its column headings.
// The newest of each kind wins.
export async function syncFromDrive(trigger: 'manual' | 'daily', by?: string): Promise<SyncSummary> {
  const all = await listFolder()
  const kindOf = (name: string) => detectKind(name) ?? detectRefKind(name)
  const known = all.filter(f => kindOf(f.name))
  // Unnamed reports: only workbooks modified in the last 45 days (keeps old clutter out).
  const cutoff = new Date(Date.now() - 45 * 86400_000).toISOString()
  const unnamed = all.filter(f => !kindOf(f.name) && /\.xlsx?$/i.test(f.name) && f.modifiedTime >= cutoff)
  // Toyota insurance reports (VD120R1 / VD130R1) are unnamed too — one per month, any age. Files
  // already read (same id + modified time) are skipped, so old ones aren't downloaded every sync.
  const insCache = await insuranceCache(supabase)
  const seen = new Map(insCache.rows.map(r => [r.file_id, r]))
  const insTodo: InsSource[] = []
  const sniffed = (await Promise.all(unnamed.map(async f => {
    const data = await downloadFile(f)
    const k = sniffKind(data)
    if (!k && seen.get(f.id)?.modified_time !== f.modifiedTime) insTodo.push({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, data })
    return k ? { ...f, name: `${KIND_LABEL[k]} (${f.name})`, data } : null
  }))).filter(<T,>(x: T | null): x is T => x !== null)
  const olderXls = all.filter(f => !kindOf(f.name) && /\.xlsx?$/i.test(f.name) && f.modifiedTime < cutoff && seen.get(f.id)?.modified_time !== f.modifiedTime)
  if (insCache.ok) insTodo.push(...await Promise.all(olderXls.map(async f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, data: await downloadFile(f) }))))

  const wanted: (DriveFile & { data?: Buffer })[] = [...known, ...sniffed]
  const newest = new Map<string, (typeof wanted)[number]>()
  for (const f of wanted) {
    const k = kindOf(f.name)!
    const cur = newest.get(k)
    if (!cur || f.modifiedTime > cur.modifiedTime) newest.set(k, f)
  }
  // FDPDetails: Toyota sends one per month — take the 6 newest; the sync uses the newest of each FDP month.
  const fdpAll = wanted.filter(f => kindOf(f.name) === 'fdp_details').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
  const fdp = fdpAll.slice(0, 6)
  // Toyota SSI: every export is a dated snapshot — keep the 24 newest (≈ two years of month-ends).
  const ssi = wanted.filter(f => kindOf(f.name) === 'ssi_survey').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 24)
  const chosen = [...[...newest.entries()].filter(([k]) => k !== 'fdp_details' && k !== 'ssi_survey').map(([, f]) => f), ...fdp, ...ssi]
  // Download all files at the same time (much faster than one by one).
  const files: SyncFile[] = await Promise.all(
    chosen.map(async f => ({ name: f.name, data: f.data ?? await downloadFile(f), modifiedTime: f.modifiedTime })),
  )
  if (files.length === 0) throw new Error('No dealer export files found in the Drive folder.')
  const summary = await runDealerSync(supabase, files, { trigger, by })
  // Insurance reports → Insurance Renewal tab (never blocks the main sync).
  if (!insCache.ok) {
    summary.warnings.push('Insurance reports not read yet — run supabase/insurance.sql in Supabase once.')
  } else {
    try {
      const ins = await importInsurance(supabase, insTodo)
      for (const x of ins.found) if (x.id) seen.set(x.id, { file_id: x.id, modified_time: null, report: x.report, report_month: x.month })
      summary.insurance = { read: ins.read, policies: ins.policies, months: ins.months }
    } catch (e: any) {
      summary.warnings.push(`Insurance reports: ${String(e?.message ?? e)}`)
    }
  }
  // Files the sync no longer needs (owner, 20 Dec 2026 — Dashboard "Update" trashes them via the
  // owner's Apps Script, scripts/drive-cleanup.gs): older copies of each Toyota export. Kept: the newest
  // of each kind, the 3 newest FDPDetails, the newest SSI export (older SSI figures are already saved as
  // snapshots), the Google Sheets, and anything the sync doesn't recognise (PDFs, insurance reports…).
  const keepN = (k: string) => (k === 'fdp_details' ? 6 : 1)
  const isRef = (k: string) => k === 'master_reference' || k === 'targets' || k === 'fdp_plan'
  const groups = new Map<string, typeof wanted>()
  for (const f of wanted) {
    const k = kindOf(f.name)!
    if (isRef(k) || f.mimeType.startsWith('application/vnd.google-apps')) continue
    groups.set(k, [...(groups.get(k) ?? []), f])
  }
  // Insurance reports: one per report + month — an older copy of the same month is no longer needed.
  for (const f of all) {
    const c = seen.get(f.id)
    if (!c || (c.report !== 'first' && c.report !== 'renewal') || !c.report_month) continue
    const k = `ins:${c.report}:${c.report_month}`
    groups.set(k, [...(groups.get(k) ?? []), f])
  }
  // FDPDetails: a file the sync didn't use has a newer file for the same FDP month → no longer needed.
  // Never one the sync used (each month's newest). Beyond the 6 newest = old months.
  const usedFdp = new Set(summary.files.filter(x => x.kind === 'fdp_details' && x.used).map(x => x.name))
  const fdpObsolete = [...fdp.filter(f => !usedFdp.has(f.name)), ...fdpAll.slice(6)]
  groups.delete('fdp_details')
  summary.obsolete = [...[...groups.values()].flatMap(list =>
    list.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(keepN(kindOf(list[0].name) ?? ''))), ...fdpObsolete]
    .map(f => ({ id: f.id, name: f.name.replace(/^[^(]+\((.+)\)$/, '$1'), modifiedTime: f.modifiedTime }))
  return summary
}

// Import files uploaded directly in the app (backup path if Drive isn't reachable).
export async function syncFromUploads(files: SyncFile[], by: string): Promise<SyncSummary> {
  const labelled = files.map(f => {
    if (detectKind(f.name) || detectRefKind(f.name) || !/\.xlsx?$/i.test(f.name)) return f
    const k = sniffKind(f.data)
    return k ? { ...f, name: `${KIND_LABEL[k]} (${f.name})` } : f
  })
  const summary = await runDealerSync(supabase, labelled, { trigger: 'upload', by })
  const other = labelled.filter(f => !detectKind(f.name) && !detectRefKind(f.name) && /\.xlsx?$/i.test(f.name))
  if (other.length) {
    try {
      const ins = await importInsurance(supabase, other.map(f => ({ name: f.name, data: f.data })))
      if (ins.read) summary.insurance = { read: ins.read, policies: ins.policies, months: ins.months }
    } catch (e: any) { summary.warnings.push(`Insurance reports: ${String(e?.message ?? e)}`) }
  }
  return summary
}

export async function lastSyncRun() {
  const { data } = await supabase.from('sync_runs').select('*').order('started_at', { ascending: false }).limit(1).maybeSingle()
  return data as null | { started_at: string; finished_at: string | null; trigger: string; triggered_by: string | null; ok: boolean | null; summary: SyncSummary; error: string | null }
}
