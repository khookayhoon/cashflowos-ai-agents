import 'server-only'
import { supabaseLong as supabase } from '@/lib/supabase'
import { downloadFile, listFolder } from './drive'
import { detectKind } from './parse'
import { detectRefKind } from './reference'
import { runDealerSync, type SyncFile, type SyncSummary } from './sync-core'

// Pull the dealer exports from the shared Google Drive folder and import them.
// Only files we recognise are downloaded; the newest of each kind wins.
export async function syncFromDrive(trigger: 'manual' | 'daily', by?: string): Promise<SyncSummary> {
  const all = await listFolder()
  const kindOf = (name: string) => detectKind(name) ?? detectRefKind(name)
  const wanted = all.filter(f => kindOf(f.name))
  const newest = new Map<string, (typeof wanted)[number]>()
  for (const f of wanted) {
    const k = kindOf(f.name)!
    const cur = newest.get(k)
    if (!cur || f.modifiedTime > cur.modifiedTime) newest.set(k, f)
  }
  // FDPDetails: Toyota sends one per month, so also take the 3 newest (this + next month).
  const fdp = wanted.filter(f => kindOf(f.name) === 'fdp_details').sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).slice(0, 3)
  const chosen = [...[...newest.entries()].filter(([k]) => k !== 'fdp_details').map(([, f]) => f), ...fdp]
  // Download all files at the same time (much faster than one by one).
  const files: SyncFile[] = await Promise.all(
    chosen.map(async f => ({ name: f.name, data: await downloadFile(f), modifiedTime: f.modifiedTime })),
  )
  if (files.length === 0) throw new Error('No dealer export files found in the Drive folder.')
  return runDealerSync(supabase, files, { trigger, by })
}

// Import files uploaded directly in the app (backup path if Drive isn't reachable).
export async function syncFromUploads(files: SyncFile[], by: string): Promise<SyncSummary> {
  return runDealerSync(supabase, files, { trigger: 'upload', by })
}

export async function lastSyncRun() {
  const { data } = await supabase.from('sync_runs').select('*').order('started_at', { ascending: false }).limit(1).maybeSingle()
  return data as null | { started_at: string; finished_at: string | null; trigger: string; triggered_by: string | null; ok: boolean | null; summary: SyncSummary; error: string | null }
}
