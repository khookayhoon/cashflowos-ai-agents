import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'

// Open the competitor quotation attached to an SOS: Owner / Manager / Executive, or the SA it belongs to.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const deny = (msg: string, status: number) => new NextResponse(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return deny('Please log in again.', 401)
  const id = Number((await params).id)
  const { data } = await supabase.from('records').select('meta').eq('id', id).eq('category', 'sos').maybeSingle()
  if (!data?.meta?.proof_path) return deny('File not found.', 404)
  if (user.role === 'advisor') {
    const adv = await getAdvisors()
    if (String(data.meta.advisor) !== adv.short(user.advisor_name)) return deny("You don't have permission to open this file.", 403)
  } else if (!['owner', 'manager', 'executive'].includes(user.role)) return deny("You don't have permission to open this file.", 403)
  const { data: signed, error } = await supabase.storage.from('vault').createSignedUrl(String(data.meta.proof_path), 300)
  if (error || !signed?.signedUrl) return deny('Could not open the file — it may have been removed.', 404)
  const res = NextResponse.redirect(signed.signedUrl, 302)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
