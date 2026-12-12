import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { can } from '@/lib/roles'
import { advisorOwns } from '@/lib/dealer/data'

// Open a payment-proof file: checks who's asking, then redirects to a 5-minute
// signed link (the 'vault' bucket is private). Allowed: checkers (Admin / Owner /
// Manager / Executive), the uploader, or the Advisor whose car/booking it is.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const deny = (msg: string, status: number) =>
  new NextResponse(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return deny('Please log in again.', 401)

  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return deny('Proof not found.', 404)

  const { data } = await supabase
    .from('payment_proofs')
    .select('id,file_path,uploaded_by,chassis_no,rco_no')
    .eq('id', id)
    .maybeSingle()
  const p = data as { id: number; file_path: string; uploaded_by: number | null; chassis_no: string | null; rco_no: string | null } | null
  if (!p) return deny('Proof not found.', 404)

  const allowed =
    can.verifyPayment(user.role) ||
    p.uploaded_by === user.id ||
    (user.role === 'advisor' && (await advisorOwns(user, { chassis_no: p.chassis_no, rco_no: p.rco_no })))
  if (!allowed) return deny("You don't have permission to open this file.", 403)

  const { data: signed, error } = await supabase.storage.from('vault').createSignedUrl(p.file_path, 300)
  if (error || !signed?.signedUrl) return deny('Could not open the file — it may have been removed.', 404)

  const res = NextResponse.redirect(signed.signedUrl, 302)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
