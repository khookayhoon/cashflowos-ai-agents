import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { getCurrentUser, logActivity } from '@/lib/auth'
import { supabase, supabaseLong } from '@/lib/supabase'
import { can } from '@/lib/roles'
import { advisorOwns } from '@/lib/dealer/data'

// Attach a Letter of Undertaking (LoU) to a loan booking (RCO): finance company + PDF/JPG.
// Advisors: only their own bookings (checked here). Owner / Manager / Executive: any booking.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 4 * 1024 * 1024
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg' }
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status })
const str = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v.trim() : '')

export async function POST(req: Request) {
  const user = await getCurrentUser()
  if (!user) return fail('Please log in again.', 401)
  if (!can.uploadProof(user.role)) return fail("You don't have permission to attach an LoU.", 403)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return fail('Could not read the upload — the file may be too big (max 4 MB).')
  }

  const rco_no = str(form.get('rco_no')).toUpperCase().slice(0, 20)
  if (!rco_no) return fail('Missing RCO#.')
  const finance = str(form.get('finance')).toUpperCase().replace(/\s+/g, ' ').slice(0, 40)
  if (!finance) return fail('Choose or type the finance company.')

  const file = form.get('file')
  if (!file || typeof file === 'string' || file.size === 0) return fail('Attach the LoU as a PDF or JPG.')
  if (file.size > MAX_BYTES) return fail('That file is over 4 MB — compress the PDF or take a smaller photo.')
  const nameExt = (file.name.split('.').pop() ?? '').toLowerCase()
  const mime = TYPES[file.type] ? file.type : !file.type || file.type === 'application/octet-stream' ? EXT_MIME[nameExt] : undefined
  if (!mime) return fail('The LoU must be a PDF or JPG file.')

  const { data: order } = await supabase.from('dealer_orders').select('rco_no').eq('rco_no', rco_no).eq('active', true).maybeSingle()
  if (!order) return fail('That booking is no longer open — refresh the page.')
  if (!can.seeAllDealerData(user.role)) {
    if (!user.advisor_name) return fail("Your account isn't linked to an advisor name yet — ask the Owner/Manager (Team & Access).", 403)
    if (!(await advisorOwns(user, { rco_no }))) return fail('You can only attach an LoU to your own bookings.', 403)
  }

  const file_path = `lou/${crypto.randomUUID()}.${TYPES[mime]}`
  const up = await supabaseLong.storage.from('vault').upload(file_path, Buffer.from(await file.arrayBuffer()), { contentType: mime, upsert: false })
  if (up.error) {
    console.warn('[KKH] LoU upload failed:', up.error.message)
    return fail('Could not save the file — please try again.', 500)
  }
  const { error } = await supabase.from('order_lou').insert({
    rco_no, finance, file_path, file_mime: mime, file_name: file.name.slice(0, 200) || null,
    uploaded_by: user.id, uploaded_by_name: user.name,
  })
  if (error) {
    console.warn('[KKH] LoU insert failed:', error.message)
    await supabase.storage.from('vault').remove([file_path])
    return fail('Could not save the LoU — please try again.', 500)
  }
  await logActivity(user, 'lou_attached', { rco_no, finance })
  return NextResponse.json({ ok: true, message: `LoU (${finance}) attached.` })
}
