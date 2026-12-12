import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { deleteSessionByToken, getCurrentUser, logActivity } from '@/lib/auth'
import { SESSION_COOKIE } from '@/lib/session-core'

// Logs out THIS device: deletes the session row and clears the cookie.
export const runtime = 'nodejs'

export async function POST() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const user = await getCurrentUser()
  if (token) await deleteSessionByToken(token)
  if (user) await logActivity(user, 'logout')
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(SESSION_COOKIE)
  return res
}
