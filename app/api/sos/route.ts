import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { getCurrentUser, logActivity } from '@/lib/auth'
import { supabase, supabaseLong } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { notifyManagement, rmText, escHtml } from '@/lib/sos'

// Raise an SOS on a lead (tough discount case). The SA must give: customer's area, who approached
// first, the competitor that undercut us, their offer (discount or OTR price) and our current offer.
// Optional proof (competitor quotation photo / PDF) goes to the private 'vault' bucket.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 8 * 1024 * 1024
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status })
const str = (v: FormDataEntryValue | null, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const money = (v: FormDataEntryValue | null) => { const s = str(v, 20); if (!s) return null; const n = Number(s.replace(/[^\d.]/g, '')); return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? n : NaN }

export async function POST(req: Request) {
  const user = await getCurrentUser()
  if (!user) return fail('Please log in again.', 401)
  if (!['owner', 'manager', 'advisor'].includes(user.role)) return fail('Only SAs (or Owner / Manager) raise an SOS.', 403)
  let form: FormData
  try { form = await req.formData() } catch { return fail('Could not read the form — the file may be too big (max 8 MB).') }

  const lead_id = Number(str(form.get('lead_id'), 12))
  const { data: lead } = await supabase.from('records').select('id,title,status,meta').eq('id', lead_id).eq('category', 'lead').maybeSingle()
  if (!lead) return fail('That lead no longer exists.')
  const adv = await getAdvisors()
  if (user.role === 'advisor' && String(lead.meta?.advisor ?? '') !== adv.short(user.advisor_name)) return fail('You can only raise an SOS on your own leads.', 403)
  if (['order', 'lost', 'closed'].includes(String(lead.status))) return fail('This lead is already closed.')
  const { data: openCase } = await supabase.from('records').select('id').eq('category', 'sos').eq('meta->>lead_id', String(lead_id)).neq('status', 'answered').maybeSingle()
  if (openCase) return fail('There is already an SOS waiting for a reply on this lead.')

  const area = str(form.get('area'), 60)
  const first = str(form.get('first_approach'), 12)
  const competitor = str(form.get('competitor'), 80)
  const brand = str(form.get('competitor_brand'), 30)
  const their_discount = money(form.get('their_discount'))
  const their_otr = money(form.get('their_otr'))
  const freebies = str(form.get('their_freebies'), 160)
  const our_discount = money(form.get('our_discount'))
  const decide_by = str(form.get('decide_by'), 10)
  const note = str(form.get('note'), 500)
  if (!area) return fail('Key in the customer’s area / town.')
  if (!['us', 'competitor'].includes(first)) return fail('Choose who the customer went to first.')
  if (!competitor) return fail('Key in the dealer that undercut us (outlet name).')
  if (Number.isNaN(their_discount) || Number.isNaN(their_otr) || Number.isNaN(our_discount)) return fail('Amounts must be numbers in RM, e.g. 3500.')
  if (their_discount == null && their_otr == null) return fail('Key in the competitor’s discount or their on-the-road price.')
  if (our_discount == null) return fail('Key in our current discount offer (RM).')
  if (decide_by && !/^\d{4}-\d{2}-\d{2}$/.test(decide_by)) return fail('Pick the decision date from the calendar.')

  let proof_path: string | null = null, proof_mime: string | null = null, proof_name: string | null = null
  const file = form.get('file')
  if (file && typeof file !== 'string' && file.size > 0) {
    if (file.size > MAX_BYTES) return fail('The proof file is over 8 MB.')
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    const mime = TYPES[file.type] ? file.type : !file.type || file.type === 'application/octet-stream' ? EXT_MIME[ext] : undefined
    if (!mime) return fail('Proof must be a PDF, JPG or PNG.')
    proof_path = `sos/${crypto.randomUUID()}.${TYPES[mime]}`
    const up = await supabaseLong.storage.from('vault').upload(proof_path, Buffer.from(await file.arrayBuffer()), { contentType: mime, upsert: false })
    if (up.error) return fail('Could not save the proof file — please try again.', 500)
    proof_mime = mime; proof_name = file.name.slice(0, 200)
  }

  const m = lead.meta ?? {}
  const advisor = String(m.advisor ?? '')
  const { data: acts } = m.activity_id ? await supabase.from('records').select('title').eq('id', m.activity_id).maybeSingle() : { data: null }
  const { error } = await supabase.from('records').insert({
    title: lead.title, category: 'sos', status: 'open', amount: our_discount ?? 0, due_date: decide_by || null, notes: note || null,
    meta: {
      lead_id, advisor, source: acts?.title ? `Activity: ${acts.title}` : m.source ?? null, area, first_approach: first,
      competitor, competitor_brand: brand || null, their_discount, their_otr, their_freebies: freebies || null, our_discount,
      model: m.model ?? null, variant: m.deal?.variant ?? null, colour: m.deal?.colour ?? null, decide_by: decide_by || null,
      proof_path, proof_mime, proof_name, raised_by: user.name ?? user.email, mock: m.mock === true ? true : undefined,
    },
  })
  if (error) {
    if (proof_path) await supabase.storage.from('vault').remove([proof_path])
    return fail('Could not save the SOS — please try again.', 500)
  }
  await logActivity(user, 'sos_raised', { lead_id, competitor })
  await notifyManagement(`🆘 <b>SOS from ${escHtml(advisor)}</b> — ${escHtml(lead.title)} (${escHtml(String(m.model ?? ''))})\n${escHtml(competitor)} offers ${their_discount != null ? rmText(their_discount) + ' discount' : 'OTR ' + rmText(their_otr)}; we offer ${rmText(our_discount)}.\nOpen KKH OS › Leads › SOS to evaluate.`)
  return NextResponse.json({ ok: true, message: 'SOS sent — management will evaluate it and reply here.' })
}
