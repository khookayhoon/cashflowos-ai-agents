import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { supabase } from '@/lib/supabase'
import {
  createSession, hasAnyUser, hashPassword, logActivity, normEmail, passwordProblem,
  sessionCookie, tooManyFailures, validEmail, verifyPassword,
} from '@/lib/auth'

// 🔒 Don't edit — this keeps your robot safe.
// POST { mode: 'login', email, password }
//   → checks the password, starts a session, sets the login cookie.
// POST { mode: 'setup', passcode, name, email, password }
//   → ONE TIME ONLY: while no users exist, the old APP_PASSCODE proves you're the
//     owner and creates your Owner account. Once any user exists this is refused,
//     so the old passcode no longer opens anything.

export const runtime = 'nodejs'

const fail = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status })

function passcodeMatches(submitted: string): boolean {
  const passcode = (process.env.APP_PASSCODE ?? '').trim()
  if (!passcode) return false
  const a = crypto.createHash('sha256').update(submitted.trim()).digest()
  const b = crypto.createHash('sha256').update(passcode).digest()
  return crypto.timingSafeEqual(a, b)
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail(400, 'Bad request.')

  try {
    if (body.mode === 'setup') {
      if (await hasAnyUser()) return fail(409, 'Setup is already done — log in with your email and password.')
      if (!(process.env.APP_PASSCODE ?? '').trim()) return fail(400, 'APP_PASSCODE is not set on the server, so first-time setup is unavailable.')
      if (!passcodeMatches(String(body.passcode ?? ''))) return fail(401, "That passcode didn't match.")
      const email = normEmail(body.email)
      const name = String(body.name ?? '').trim().slice(0, 80)
      if (!name) return fail(400, 'Please enter your name.')
      if (!validEmail(email)) return fail(400, 'Please enter a valid email.')
      const problem = passwordProblem(String(body.password ?? ''))
      if (problem) return fail(400, problem)

      const { data: user, error } = await supabase
        .from('app_users')
        .insert({ email, name, role: 'owner', status: 'active', password_hash: await hashPassword(body.password) })
        .select('id,email')
        .single()
      if (error || !user) return fail(500, 'Could not create the owner account: ' + (error?.message ?? 'unknown'))
      await logActivity(user, 'owner_setup', { name })
      const res = NextResponse.json({ ok: true })
      res.cookies.set(sessionCookie(await createSession(user.id)))
      return res
    }

    // ── normal login ──
    const email = normEmail(body.email)
    const password = String(body.password ?? '')
    if (!email || !password) return fail(400, 'Enter your email and password.')
    if (await tooManyFailures(email)) return fail(429, 'Too many wrong tries. Wait 15 minutes, or ask the owner for a reset link.')

    const { data: user } = await supabase
      .from('app_users')
      .select('id,email,status,password_hash')
      .eq('email', email)
      .maybeSingle()

    // Always run the (slow) hash check so a wrong email and a wrong password take
    // the same time — that way the page can't be used to discover who has an account.
    const ok = await verifyPassword(password, user?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAA')
    if (!user || !ok) {
      await logActivity(user ? { id: user.id, email } : null, 'login_failed', {}, email)
      return fail(401, "That email and password don't match.")
    }
    if (user.status === 'disabled') {
      await logActivity({ id: user.id, email }, 'login_blocked', { reason: 'disabled' })
      return fail(403, 'This account has been disabled. Ask the owner if you think this is a mistake.')
    }
    if (user.status !== 'active') return fail(403, 'Finish setting up your account using your invite link first.')

    await logActivity({ id: user.id, email }, 'login')
    const res = NextResponse.json({ ok: true })
    res.cookies.set(sessionCookie(await createSession(user.id)))
    return res
  } catch (e: any) {
    return fail(500, 'Server problem: ' + (e?.message ?? 'unknown'))
  }
}
