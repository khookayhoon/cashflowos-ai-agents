import { NextResponse } from 'next/server'
import { requireUser, logActivity } from '@/lib/auth'
import { can } from '@/lib/roles'
import { driveConfigured } from '@/lib/dealer/drive'
import { syncFromDrive, syncFromUploads } from '@/lib/dealer/sync'

// POST /api/sync — Owner / Manager only (proxy.ts requires a login; this re-checks the role).
//   • JSON body (or empty)  → pull the latest exports from the shared Google Drive folder
//   • multipart "files"     → import uploaded export files directly (backup path)
export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_FILE = 8 * 1024 * 1024

export async function POST(req: Request) {
  let user
  try {
    user = await requireUser()
  } catch {
    return NextResponse.json({ ok: false, message: 'Please log in again.' }, { status: 401 })
  }
  if (!can.syncDrive(user.role)) return NextResponse.json({ ok: false, message: 'Only an Owner or Manager can sync.' }, { status: 403 })

  try {
    const ct = req.headers.get('content-type') || ''
    let summary
    if (ct.includes('multipart/form-data')) {
      const form = await req.formData()
      const uploads = form.getAll('files').filter((f): f is File => typeof f === 'object' && 'arrayBuffer' in f)
      if (uploads.length === 0) return NextResponse.json({ ok: false, message: 'Choose the export files to upload.' }, { status: 400 })
      if (uploads.some(f => f.size > MAX_FILE)) return NextResponse.json({ ok: false, message: 'Each file must be 8 MB or smaller.' }, { status: 400 })
      const files = await Promise.all(uploads.map(async f => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })))
      summary = await syncFromUploads(files, user.email)
    } else {
      if (!driveConfigured()) return NextResponse.json({ ok: false, message: 'Google Drive isn’t connected yet (GOOGLE_SERVICE_ACCOUNT_JSON / DRIVE_FOLDER_ID missing).' }, { status: 400 })
      summary = await syncFromDrive('manual', user.email)
    }
    await logActivity(user, 'dealer_sync', { sales: summary.sales ?? 0, orders: summary.orders?.active ?? 0, stock: summary.stock?.active ?? 0 })
    return NextResponse.json({ ok: true, summary })
  } catch (e: any) {
    return NextResponse.json({ ok: false, message: String(e?.message ?? e) }, { status: 500 })
  }
}
