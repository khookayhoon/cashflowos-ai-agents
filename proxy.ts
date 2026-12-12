import { NextResponse, type NextRequest } from 'next/server'
import { lookupSession, SESSION_COOKIE } from '@/lib/session-core'
import { canOpen } from '@/lib/roles'

// 🔒 Don't edit — this keeps your robot safe.
// The page lock (Next 16 calls this file `proxy.ts`). Every page request:
//   1) no valid session (missing, expired, or user disabled) → /login
//   2) logged in but your ROLE can't open this page          → back to Dashboard
// The session is checked against the database each time, so disabling a user in
// Admin locks them out on their very next click. Server actions ALSO re-check
// permissions themselves (lib/auth.ts requireUser) — this lock is the first line.
export async function proxy(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  const session = await lookupSession(token)

  if (!session) {
    const url = req.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    const res = NextResponse.redirect(url)
    if (token) res.cookies.delete(SESSION_COOKIE) // stale cookie → clear it
    return res
  }

  if (!canOpen(session.user.role, req.nextUrl.pathname)) {
    const url = req.nextUrl.clone()
    url.pathname = '/'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

// The lock covers every page EXCEPT these, which must work without logging in:
//   • /login, /api/login, /api/logout     — the login screen and its endpoints
//   • /invite/*, /api/invite              — "set your password" links for new staff
//   • /api/telegram                       — Telegram's webhook (own secret-header guard)
//   • /api/cron-daily                     — the daily cron (own Bearer guard)
//   • /manifest.webmanifest, /manifest.json, /icons/*, /favicon.ico, /_next/*
//                                         — what Add-to-Home-Screen and page rendering need
export const config = {
  matcher: [
    '/((?!login|api/login|api/logout|invite|api/invite|api/telegram|api/cron-daily|manifest\\.webmanifest|manifest\\.json|icons|_next|favicon\\.ico).*)',
  ],
}
