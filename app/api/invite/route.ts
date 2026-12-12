import { NextResponse } from 'next/server'
import { supabase } from '@/lib/supabase'
import {
  createSession, findLinkToken, hashPassword, logActivity, passwordProblem, revokeSessions, sessionCookie,
} from '@/lib/auth'

// 🔒 Don't edit — this keeps your robot safe.
// POST { token, password } — a new team member (invite link) or someone who
// forgot their password (reset link) chooses a password. The link works ONCE,
// then they're logged in. A reset also logs that person out everywhere else.
export const runtime = 'nodejs'

const fail = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status })

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const token = String(body?.token ?? '')
  const password = String(body?.password ?? '')
  try {
    const link = await findLinkToken(token)
    if (!link) return fail(410, 'This link has expired or was already used. Ask the owner for a new one.')
    const problem = passwordProblem(password)
    if (problem) return fail(400, problem)

    // Mark the link used FIRST (only if still unused) so it can't be used twice.
    const { data: claimed } = await supabase
      .from('app_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', link.tokenId)
      .is('used_at', null)
      .select('id')
    if (!claimed?.length) return fail(410, 'This link was already used. Ask the owner for a new one.')

    await revokeSessions(link.user.id)
    const { error } = await supabase
      .from('app_users')
      .update({ password_hash: await hashPassword(password), status: 'active' })
      .eq('id', link.user.id)
    if (error) return fail(500, 'Could not save your password: ' + error.message)

    await logActivity({ id: link.user.id, email: link.user.email }, link.kind === 'invite' ? 'invite_accepted' : 'password_reset')
    const res = NextResponse.json({ ok: true })
    res.cookies.set(sessionCookie(await createSession(link.user.id)))
    return res
  } catch (e: any) {
    return fail(500, 'Server problem: ' + (e?.message ?? 'unknown'))
  }
}
