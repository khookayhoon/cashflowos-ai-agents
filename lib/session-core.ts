// 🔒 Don't edit — this keeps your robot safe.
// The ONE place that turns a login cookie into a user. Used by BOTH proxy.ts (the
// page lock) and lib/auth.ts (the server). Uses plain fetch + Web Crypto so it
// runs anywhere. Never import this into a 'use client' file (it reads the
// service key — which only exists on the server anyway).
import type { Role } from './roles'

export const SESSION_COOKIE = 'kkh_session'

export type SessionUser = { id: number; email: string; name: string; role: Role; advisor_name: string | null }

const base = () =>
  (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v\d+$/i, '')
const key = () => (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()

export async function sha256hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
}

// Returns the logged-in user for a cookie value, or null. A session only counts if
// it exists, hasn't expired, and its user is ACTIVE (disabled = locked out at once).
export async function lookupSession(token: string | undefined): Promise<{ sessionId: number; user: SessionUser } | null> {
  if (!token || token.length < 20 || !base() || !key()) return null
  try {
    const h = await sha256hex(token)
    const url =
      `${base()}/rest/v1/app_sessions?token_hash=eq.${h}` +
      `&select=id,expires_at,user:app_users(id,email,name,display_name,role,status,advisor_name)&limit=1`
    const res = await fetch(url, {
      headers: { apikey: key(), Authorization: `Bearer ${key()}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return null
    const rows = (await res.json()) as any[]
    const row = rows[0]
    if (!row || !row.user) return null
    if (new Date(row.expires_at).getTime() < Date.now()) return null
    if (row.user.status !== 'active') return null
    return {
      sessionId: row.id,
      // The Owner-chosen display name replaces the person's own name everywhere in the app.
      user: { id: row.user.id, email: row.user.email, name: (row.user.display_name || '').trim() || row.user.name, role: row.user.role, advisor_name: row.user.advisor_name ?? null },
    }
  } catch {
    return null
  }
}
