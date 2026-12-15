import 'server-only'
import { supabaseLong as supabase } from '@/lib/supabase'
import { downloadFile, listFolder, type DriveFile } from './drive'
import { detectKind, sniffKind, KIND_LABEL } from './parse'
import { detectRefKind } from './reference'
import { runDealerSync, type SyncFile, type SyncSummary } from './sync-core'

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
  const sniffed = (await Promise.all(unnamed.map(async f => {
    const data = await downloadFile(f)
    const k = sniffKind(data)
    return k ? { ...f, name: `${KIND_LABEL[k]} (${f.name})`, data } : null
  }))).filter(<T,>(x: T | null): x is T => x !== null)

  const wanted: (DriveFile & { data?: Buffer })[] = [...known, ...sniffed]
  const newest = new Map<string, (typeof wanted)[number]>()
  for (const f of wanted) {
    const k = kindOf(f.name)!
    const cur = newest.get(k)
    if (!cur || f.modifiedTime > cur.modifiedTime) newest.set(k, f)
  }
  // FDPDetails: Toyota sends one per month, so also take the 3 newest (this + next month).
  const fdp = wanted.filter(f => kindOf(f.name) === 'fdp_details').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 3)
  // Toyota SSI: every export is a dated snapshot — keep the 24 newest (≈ two years of month-ends).
  const ssi = wanted.filter(f => kindOf(f.name) === 'ssi_survey').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 24)
  const chosen = [...[...newest.entries()].filter(([k]) => k !== 'fdp_details' && k !== 'ssi_survey').map(([, f]) => f), ...fdp, ...ssi]
  // Download all files at the same time (much faster than one by one).
  const files: SyncFile[] = await Promise.all(
    chosen.map(async f => ({ name: f.name, data: f.data ?? await downloadFile(f), modifiedTime: f.modifiedTime })),
  )
  if (files.length === 0) throw new Error('No dealer export files found in the Drive folder.')
  return runDealerSync(supabase, files, { trigger, by })
}

// Import files uploaded directly in the app (backup path if Drive isn't reachable).
export async function syncFromUploads(files: SyncFile[], by: string): Promise<SyncSummary> {
  const labelled = files.map(f => {
    if (detectKind(f.name) || detectRefKind(f.name) || !/\.xlsx?$/i.test(f.name)) return f
    const k = sniffKind(f.data)
    return k ? { ...f, name: `${KIND_LABEL[k]} (${f.name})` } : f
  })
  return runDealerSync(supabase, labelled, { trigger: 'upload', by })
}

export async function lastSyncRun() {
  const { data } = await supabase.from('sync_runs').select('*').order('started_at', { ascending: false }).limit(1).maybeSingle()
  return data as null | { started_at: string; finished_at: string | null; trigger: string; triggered_by: string | null; ok: boolean | null; summary: SyncSummary; error: string | null }
}
