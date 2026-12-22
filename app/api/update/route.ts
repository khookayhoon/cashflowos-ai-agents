import { NextResponse } from 'next/server'
import { requireUser, logActivity } from '@/lib/auth'
import { can } from '@/lib/roles'
import { driveConfigured } from '@/lib/dealer/drive'
import { syncFromDrive } from '@/lib/dealer/sync'

// POST /api/update — Dashboard "Update" button (owner, 20 Dec 2026). Owner / Manager only.
//   1. Sync: read the latest exports from the Google Drive folder (same as Sync now).
//   2. Clean up: send the files the sync no longer needs (older copies) to the owner's Apps Script
//      (scripts/drive-cleanup.gs), which moves them to the Drive trash — only the owner can trash files
//      in their own Drive, so KKH OS's read-only robot can't do it itself.
// Needs DRIVE_CLEANUP_URL (the Apps Script web-app address) and DRIVE_CLEANUP_TOKEN (the secret word);
// without them the sync still runs and the old files are just listed.
export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST() {
  let user
  try {
    user = await requireUser()
  } catch {
    return NextResponse.json({ ok: false, message: 'Please log in again.' }, { status: 401 })
  }
  if (!can.syncDrive(user.role)) return NextResponse.json({ ok: false, message: 'Only an Owner or Manager can update.' }, { status: 403 })
  if (!driveConfigured()) return NextResponse.json({ ok: false, message: 'Google Drive isn’t connected yet.' }, { status: 400 })

  let summary
  try {
    summary = await syncFromDrive('manual', user.email)
  } catch (e: any) {
    return NextResponse.json({ ok: false, message: `Update failed: ${String(e?.message ?? e)}` }, { status: 500 })
  }

  const obsolete = summary.obsolete ?? []
  const url = process.env.DRIVE_CLEANUP_URL?.trim()
  const token = process.env.DRIVE_CLEANUP_TOKEN?.trim()
  let cleanup: { configured: boolean; trashed: { id: string; name: string }[]; skipped: { id: string; reason: string }[]; error?: string } =
    { configured: !!(url && token), trashed: [], skipped: [] }
  if (url && token && obsolete.length) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, trash: obsolete.map(f => f.id) }), redirect: 'follow' })
      const j = await res.json().catch(() => null)
      // Name the files the script couldn't trash, in plain words (e.g. uploaded from another Google account).
      const nameOf = new Map(obsolete.map(f => [f.id, f.name]))
      const plain = (r: string) => (/access denied/i.test(r) ? 'uploaded from another Google account — only that account can delete it' : r)
      if (j?.ok) cleanup = { configured: true, trashed: j.trashed ?? [], skipped: (j.skipped ?? []).map((x: { id: string; reason: string }) => ({ id: nameOf.get(x.id) ?? x.id, reason: plain(x.reason) })) }
      else cleanup.error = j?.error ? `Drive cleanup refused: ${j.error}` : res.status === 401 || res.status === 403 ? `Drive cleanup script said “not authorised” (${res.status}) — in Apps Script set the web app’s “Who has access” to Anyone and use the /exec address.` : `Drive cleanup didn’t answer (${res.status}).`
    } catch (e: any) {
      cleanup.error = `Drive cleanup failed: ${String(e?.message ?? e)}`
    }
  }

  await logActivity(user, 'dashboard_update', { sales: summary.sales ?? 0, orders: summary.orders?.active ?? 0, stock: summary.stock?.active ?? 0, obsolete: obsolete.length, trashed: cleanup.trashed.length })
  return NextResponse.json({ ok: true, summary, obsolete, cleanup })
}
