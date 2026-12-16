import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { getCurrentUser, logActivity } from '@/lib/auth'
import { supabase, supabaseLong } from '@/lib/supabase'

// Upload a Hiewa commission memo (PDF / JPG / PNG) with what it changes:
// valid from–to, applies to (ALL / model group / model code), incentive or deduction, RM per car.
// Owner / Manager only. The file goes to the private 'vault' bucket; the rule is a `records` row
// (category 'comm_memo') that the Commission estimate applies to cars registered in that period.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 8 * 1024 * 1024
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status })
const str = (v: FormDataEntryValue | null, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

export async function POST(req: Request) {
  const user = await getCurrentUser()
  if (!user) return fail('Please log in again.', 401)
  if (user.role !== 'owner' && user.role !== 'manager') return fail('Only an Owner or Manager uploads memos.', 403)

  let form: FormData
  try { form = await req.formData() } catch { return fail('Could not read the upload — the file may be too big (max 8 MB).') }

  const memo_no = str(form.get('memo_no'), 40)
  const title = str(form.get('title'), 120)
  const valid_from = str(form.get('valid_from'), 10)
  const valid_to = str(form.get('valid_to'), 10)
  const applies = str(form.get('applies'), 40).toUpperCase() || 'ALL'
  const kind = str(form.get('kind'), 12) === 'deduction' ? 'deduction' : 'incentive'
  const rm = Number(str(form.get('rm'), 12).replace(/[^\d.]/g, ''))
  const note = str(form.get('note'), 500)

  if (!title) return fail('Give the memo a short title, e.g. “Year-end Yaris Cross incentive”.')
  if (!isDate(valid_from)) return fail('Pick the date the memo starts.')
  if (valid_to && (!isDate(valid_to) || valid_to < valid_from)) return fail('The end date must be on or after the start date.')
  if (!Number.isFinite(rm) || rm <= 0 || rm > 100_000) return fail('Key in the RM per car, e.g. 300.')

  const file = form.get('file')
  if (!file || typeof file === 'string' || file.size === 0) return fail('Attach the memo as a PDF, JPG or PNG.')
  if (file.size > MAX_BYTES) return fail('That file is over 8 MB — compress the PDF or take a smaller photo.')
  const ext = (file.name.split('.').pop() ?? '').toLowerCase()
  const mime = TYPES[file.type] ? file.type : !file.type || file.type === 'application/octet-stream' ? EXT_MIME[ext] : undefined
  if (!mime) return fail('The memo must be a PDF, JPG or PNG file.')

  const file_path = `memos/${crypto.randomUUID()}.${TYPES[mime]}`
  const up = await supabaseLong.storage.from('vault').upload(file_path, Buffer.from(await file.arrayBuffer()), { contentType: mime, upsert: false })
  if (up.error) return fail('Could not save the file — please try again.', 500)

  const { error } = await supabase.from('records').insert({
    title, category: 'comm_memo', status: 'active', amount: rm, due_date: valid_from, notes: note || null,
    meta: { memo_no: memo_no || null, valid_to: valid_to || null, applies, kind, rm, file_path, file_mime: mime, file_name: file.name.slice(0, 200) || null, uploaded_by: user.name ?? user.email },
  })
  if (error) {
    await supabase.storage.from('vault').remove([file_path])
    return fail('Could not save the memo — please try again.', 500)
  }
  await logActivity(user, 'comm_memo_uploaded', { memo_no, title, kind, rm, applies })
  return NextResponse.json({ ok: true, message: `Memo saved — ${kind === 'deduction' ? '−' : '+'}RM ${rm} per car for ${applies === 'ALL' ? 'all models' : applies}.` })
}
