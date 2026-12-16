import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { supabase } from '@/lib/supabase'

// Open an uploaded commission memo: any logged-in staff (advisors see why their commission changed).
// Redirects to a 5-minute signed link (the 'vault' bucket is private).
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const deny = (msg: string, status: number) => new NextResponse(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return deny('Please log in again.', 401)
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return deny('Memo not found.', 404)
  const { data } = await supabase.from('records').select('meta').eq('id', id).eq('category', 'comm_memo').maybeSingle()
  const path = data?.meta?.file_path
  if (!path) return deny('Memo not found.', 404)
  const { data: signed, error } = await supabase.storage.from('vault').createSignedUrl(String(path), 300)
  if (error || !signed?.signedUrl) return deny('Could not open the file — it may have been removed.', 404)
  const res = NextResponse.redirect(signed.signedUrl, 302)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
