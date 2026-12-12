'use client'
import { ROLE_LABEL, type Role } from '@/lib/roles'

// The "who's logged in" card at the top of the sidebar (like AdminLTE's user panel).
export async function logout() {
  await fetch('/api/logout', { method: 'POST' }).catch(() => null)
  window.location.href = '/login'
}

export const initials = (name: string, email: string) =>
  ((name || email).split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(s => s[0]).join('') || '?').toUpperCase()

export default function UserPanel({ name, email, role }: { name: string; email: string; role: Role }) {
  return (
    <div className="userpanel">
      <span className="up-avatar" aria-hidden="true">{initials(name, email)}</span>
      <div className="up-text">
        <p className="up-name" title={email}>{name || email}</p>
        <p className="up-role"><span className="up-dot" aria-hidden="true" />{ROLE_LABEL[role]}</p>
        <button type="button" className="up-out" onClick={logout}>Log out</button>
      </div>
    </div>
  )
}
