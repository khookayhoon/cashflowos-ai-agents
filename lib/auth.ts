import 'server-only'
import crypto from 'crypto'
import { cache } from 'react'
import { cookies, headers } from 'next/headers'
import { supabase } from './supabase'
import { lookupSession, sha256hex, SESSION_COOKIE, type SessionUser } from './session-core'
import type { Role } from './roles'

// 🔒 Don't edit — this keeps your robot safe.
// Team logins: password hashing, sessions, invite/reset links, activity log.
//  • Passwords → scrypt (salted, slow on purpose). Never stored as plain text.
//  • Session cookies + invite/reset links → random 32-byte tokens; only their
//    SHA-256 hash is stored, so a database leak can't be replayed as a login.

export type { SessionUser }

const SESSION_DAYS = 30
export const INVITE_DAYS = 7
export const RESET_HOURS = 24
export const MIN_PASSWORD = 8

// ── passwords ─────────────────────────────────────────────────────────────
const scrypt = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))),
  )

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16)
  const key = await scrypt(pw, salt)
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  if (!stored || !stored.startsWith('scrypt$')) return false
  const [, saltB64, keyB64] = stored.split('$')
  const expected = Buffer.from(keyB64, 'base64')
  const actual = await scrypt(pw, Buffer.from(saltB64, 'base64'))
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

export function passwordProblem(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`
  if (pw.length > 200) return 'Password is too long.'
  return null
}

export const normEmail = (e: unknown) => (typeof e === 'string' ? e.trim().toLowerCase() : '')
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200

// ── sessions ──────────────────────────────────────────────────────────────
const newToken = () => crypto.randomBytes(32).toString('base64url')

export async function createSession(userId: number): Promise<string> {
  const token = newToken()
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString()
  const { error } = await supabase
    .from('app_sessions')
    .insert({ user_id: userId, token_hash: await sha256hex(token), expires_at: expires })
  if (error) throw new Error('Could not start a session: ' + error.message)
  await supabase.from('app_users').update({ last_login_at: new Date().toISOString() }).eq('id', userId)
  return token
}

export const sessionCookie = (token: string) => ({
  name: SESSION_COOKIE,
  value: token,
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: SESSION_DAYS * 86400,
})

export async function revokeSessions(userId: number) {
  await supabase.from('app_sessions').delete().eq('user_id', userId)
}

export async function deleteSessionByToken(token: string) {
  await supabase.from('app_sessions').delete().eq('token_hash', await sha256hex(token))
}

// The logged-in user for THIS request (re-checked against the database every
// request, so disabling someone locks them out immediately). Cached per request.
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  const s = await lookupSession(token)
  return s?.user ?? null
})

// Use at the top of EVERY server action. Throws if not logged in / not allowed.
export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const u = await getCurrentUser()
  if (!u) throw new Error('Please log in again.')
  if (roles && !roles.includes(u.role)) throw new Error("You don't have permission to do that.")
  return u
}

export async function hasAnyUser(): Promise<boolean> {
  const { count, error } = await supabase.from('app_users').select('id', { count: 'exact', head: true })
  if (error) throw new Error('Could not reach the users table: ' + error.message)
  return (count ?? 0) > 0
}

// ── invite / reset links ──────────────────────────────────────────────────
export async function createLinkToken(userId: number, kind: 'invite' | 'reset'): Promise<string> {
  // One live link per person: older unused links stop working.
  await supabase.from('app_tokens').delete().eq('user_id', userId).is('used_at', null)
  const token = newToken()
  const ms = kind === 'invite' ? INVITE_DAYS * 86400_000 : RESET_HOURS * 3600_000
  const { error } = await supabase.from('app_tokens').insert({
    user_id: userId,
    token_hash: await sha256hex(token),
    kind,
    expires_at: new Date(Date.now() + ms).toISOString(),
  })
  if (error) throw new Error('Could not create the link: ' + error.message)
  return token
}

export type LinkInfo = { tokenId: number; kind: 'invite' | 'reset'; user: { id: number; email: string; name: string; status: string } }

export async function findLinkToken(token: string): Promise<LinkInfo | null> {
  if (!token || token.length < 20) return null
  const { data } = await supabase
    .from('app_tokens')
    .select('id,kind,expires_at,used_at,user:app_users(id,email,name,status)')
    .eq('token_hash', await sha256hex(token))
    .maybeSingle()
  const row: any = data
  if (!row || !row.user || row.used_at) return null
  if (new Date(row.expires_at).getTime() < Date.now()) return null
  if (row.user.status === 'disabled') return null
  return { tokenId: row.id, kind: row.kind, user: row.user }
}

export async function appBaseUrl(): Promise<string> {
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

// ── activity log ──────────────────────────────────────────────────────────
export async function logActivity(
  who: { id: number; email: string } | null,
  action: string,
  detail: Record<string, unknown> = {},
  emailIfNoUser?: string,
) {
  await supabase.from('app_activity').insert({
    user_id: who?.id ?? null,
    user_email: who?.email ?? emailIfNoUser ?? null,
    action,
    detail,
  })
}

// Brute-force brake: too many wrong passwords for one email in 15 min → wait.
export async function tooManyFailures(email: string): Promise<boolean> {
  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const { count } = await supabase
    .from('app_activity')
    .select('id', { count: 'exact', head: true })
    .eq('action', 'login_failed')
    .eq('user_email', email)
    .gte('at', since)
  return (count ?? 0) >= 8
}
