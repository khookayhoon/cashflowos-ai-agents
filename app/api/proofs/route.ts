import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { getCurrentUser, logActivity } from '@/lib/auth'
import { supabase, supabaseLong } from '@/lib/supabase'
import { can } from '@/lib/roles'
import { PROOF_KINDS, PROOF_LABEL, type ProofKind } from '@/lib/dealer/types'
import { advisorOwns } from '@/lib/dealer/data'
import { telegramFor, escHtml } from '@/lib/sos'
import { sendMessage } from '@/lib/telegram'

// Upload a payment proof (photo / PDF) for a sale (chassis) or booking (RCO).
// Advisors may only upload for their own cars — checked here against the database.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 4 * 1024 * 1024
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'application/pdf': 'pdf',
}
const EXT_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heic', pdf: 'application/pdf' }

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status })
const str = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v.trim() : '')

export async function POST(req: Request) {
  const user = await getCurrentUser()
  if (!user) return fail('Please log in again.', 401)
  if (!can.uploadProof(user.role)) return fail("You don't have permission to upload payment proofs.", 403)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return fail('Could not read the upload — the file may be too big (max 4 MB).')
  }

  const kind = str(form.get('kind')) as ProofKind
  if (!(PROOF_KINDS as readonly string[]).includes(kind)) return fail('Choose what this payment is for.')

  const amountRaw = str(form.get('amount')).replace(/[,\s]/g, '').replace(/^RM/i, '')
  const amount = Number(amountRaw)
  if (!amountRaw || !Number.isFinite(amount) || amount <= 0) return fail('Enter the amount received (more than RM 0).')
  if (amount > 10_000_000) return fail('That amount looks too large — please check it.')

  const received_date = str(form.get('received_date'))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(received_date) || Number.isNaN(Date.parse(received_date))) return fail('Enter the date the money was received.')

  const chassis_no = str(form.get('chassis_no')).slice(0, 60) || null
  const rco_no = str(form.get('rco_no')).slice(0, 60) || null
  if (!chassis_no && !rco_no) return fail('This proof needs a car (chassis no.) or a booking (RCO no.).')
  if (kind === 'bank_disbursement' && !chassis_no) return fail('A bank disbursement proof must be for an invoiced car (chassis no.).')

  const note = str(form.get('note')).slice(0, 500) || null

  const file = form.get('file')
  if (!file || typeof file === 'string' || file.size === 0) return fail('Attach a photo or PDF of the payment.')
  if (file.size > MAX_BYTES) return fail('That file is over 4 MB — take a smaller photo or compress the PDF.')
  const nameExt = (file.name.split('.').pop() ?? '').toLowerCase()
  const mime = TYPES[file.type] ? file.type : !file.type || file.type === 'application/octet-stream' ? EXT_MIME[nameExt] : undefined
  if (!mime) return fail('Only photos (JPG, PNG, WEBP, HEIC) or PDF files can be uploaded.')
  const ext = TYPES[mime]

  // Advisors: only their own sale / booking (server-side check against the dealer tables).
  if (!can.seeAllDealerData(user.role)) {
    if (!user.advisor_name) return fail("Your account isn't linked to an advisor name yet — ask the Owner/Manager (Team & Access).", 403)
    if (!(await advisorOwns(user, { chassis_no, rco_no }))) return fail('You can only upload proofs for your own cars and bookings.', 403)
  }

  const file_path = `proofs/${crypto.randomUUID()}.${ext}`
  const bytes = Buffer.from(await file.arrayBuffer())
  const up = await supabaseLong.storage.from('vault').upload(file_path, bytes, { contentType: mime, upsert: false })
  if (up.error) {
    console.warn('[KKH] proof upload failed:', up.error.message)
    return fail('Could not save the file — please try again.', 500)
  }

  const { error } = await supabase.from('payment_proofs').insert({
    kind,
    chassis_no,
    rco_no,
    amount,
    received_date,
    file_path,
    file_mime: mime,
    file_name: file.name.slice(0, 200) || null,
    note,
    status: 'submitted',
    uploaded_by: user.id,
    uploaded_by_name: user.name,
  })
  if (error) {
    console.warn('[KKH] proof insert failed:', error.message)
    await supabase.storage.from('vault').remove([file_path])
    return fail('Could not save the proof — please try again.', 500)
  }

  await logActivity(user, 'proof_uploaded', { kind, amount, chassis_no, rco_no })
  // Disbursement slip → tell Admin to check the bank account and issue the receipt (owner, 16 Dec 2026).
  if (kind === 'bank_disbursement') {
    try {
      const { data: admins } = await supabase.from('app_users').select('email').eq('role', 'admin').neq('status', 'disabled')
      const { data: sale } = chassis_no ? await supabase.from('dealer_sales').select('customer_name,bank_code,reg_no').eq('chassis_no', chassis_no).maybeSingle() : { data: null }
      const text = `🏦 <b>Disbursement slip uploaded</b> by ${escHtml(user.name ?? '')}
${escHtml(String(sale?.customer_name ?? chassis_no ?? ''))} · ${escHtml(String(sale?.bank_code ?? ''))} · RM ${Number(amount).toLocaleString('en-MY')}
Check the bank account, then verify it with the receipt number in KKH OS › Disbursement.`
      for (const a of admins ?? []) { const chat = await telegramFor(a.email); if (chat) await sendMessage(chat, text) }
    } catch (e: any) { console.warn('[KKH] admin notify failed:', e?.message) }
  }
  return NextResponse.json({ ok: true, message: `${PROOF_LABEL[kind]} proof sent — it will be checked by Admin / Management.` })
}
