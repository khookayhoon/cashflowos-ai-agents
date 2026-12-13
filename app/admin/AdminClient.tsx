'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ROLES, ROLE_LABEL, ROLE_BLURB, assignableRoles, canManageUser, type Role } from '@/lib/roles'
import { changeRole, inviteUser, newLink, removeUser, setAdvisorName, setDisabled, setDisplayName, type AdminResult } from './actions'

export type TeamRow = {
  id: number; email: string; name: string; role: Role
  status: 'invited' | 'active' | 'disabled'; created_at: string; last_login_at: string | null
  advisor_name: string | null
  display_name: string | null
}
export type ActivityRow = { id: number; at: string; user_email: string | null; action: string; detail: Record<string, any> }

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : '—'

const ACTION_TEXT: Record<string, (d: Record<string, any>) => string> = {
  owner_setup: () => 'set up the Owner account',
  login: () => 'logged in',
  logout: () => 'logged out',
  login_failed: () => 'failed to log in (wrong password)',
  login_blocked: () => 'tried to log in while disabled',
  invite_created: d => `invited ${d.name ?? ''} (${d.email}) as ${ROLE_LABEL[d.role as Role] ?? d.role}`,
  invite_resent: d => `made a new invite link for ${d.email}`,
  invite_accepted: () => 'accepted their invite and set a password',
  reset_link_created: d => `made a password reset link for ${d.email}`,
  password_reset: () => 'reset their password',
  role_changed: d => `changed ${d.email} from ${ROLE_LABEL[d.from as Role] ?? d.from} to ${ROLE_LABEL[d.to as Role] ?? d.to}`,
  user_disabled: d => `disabled ${d.email}`,
  user_enabled: d => `re-enabled ${d.email}`,
  user_removed: d => `removed ${d.email}`,
  approved: d => `approved action #${d.action_id} (${d.agent})${d.ok === false ? ' — but it failed' : ''}`,
  kpi_targets_saved: d => `saved ${d.year} KPI targets (${d.cells} cells)`,
  display_name_set: d => (d.display_name ? `set ${d.email}'s display name to "${d.display_name}"` : `cleared ${d.email}'s display name`),
  model_group_set: d => `put model code ${d.code} under ${d.group}`,
  dealer_sync: d => `synced dealer data (${d.sales} sales, ${d.orders} open orders, ${d.stock} stock)`,
  advisor_linked: d => (d.advisor ? `linked ${d.email} to advisor "${d.advisor}"` : `unlinked ${d.email} from their advisor`),
  proof_uploaded: d => `uploaded a ${String(d.kind ?? '').replace(/_/g, ' ')} proof (RM ${d.amount}) for ${d.chassis_no ?? d.rco_no}`,
  proof_verified: d => `marked a payment proof received${d.chassis_no || d.rco_no ? ` for ${d.chassis_no ?? d.rco_no}` : ''}`,
  proof_rejected: d => `rejected a payment proof${d.reason ? ` (${d.reason})` : ''}`,
  rejected: d => `rejected action #${d.action_id} (${d.agent})`,
}

export default function AdminClient({ meId, meRole, team, advisors, activity }: { meId: number; meRole: Role; team: TeamRow[]; advisors: { value: string; label: string }[]; activity: ActivityRow[] }) {
  const advLabel = (full: string | null) => (full ? advisors.find(a => a.value.toUpperCase() === full.toUpperCase())?.label.split(' — ')[0] ?? full : '—')
  const roleChoices = assignableRoles(meRole)
  // Activity log shows each person's display name (or name) instead of their email.
  const byEmail = new Map(team.map(u => [u.email, (u.display_name || '').trim() || u.name || u.email]))
  const shownName = (email: string | null) => (email ? byEmail.get(email) ?? email : 'someone')
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notice, setNotice] = useState<AdminResult | null>(null)
  const [form, setForm] = useState({ name: '', email: '', role: 'advisor' as Role })
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)

  const run = (fn: () => Promise<AdminResult>, after?: () => void) =>
    start(async () => {
      setCopied(false)
      try {
        const r = await fn()
        setNotice(r)
        if (r.ok) after?.()
        router.refresh()
      } catch (e: any) {
        setNotice({ ok: false, message: e?.message || 'Something went wrong — refresh and try again.' })
      }
    })

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <>
      {notice ? (
        <div className={`abox-alert ${notice.ok ? 'ok' : 'bad'}`} role="status">
          <p>{notice.message}</p>
          {notice.link ? (
            <div className="linkbox">
              <input readOnly value={notice.link} onFocus={e => e.currentTarget.select()} aria-label="Invite link" />
              <button type="button" className="btn" onClick={() => copy(notice.link!)}>{copied ? 'Copied ✓' : 'Copy link'}</button>
              <a
                className="btn ghost"
                href={`https://wa.me/?text=${encodeURIComponent(`Hi ${notice.linkFor ?? ''}, here's your KKH OS login link: ${notice.link}`)}`}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
            </div>
          ) : null}
          <button type="button" className="abox-x" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
        </div>
      ) : null}

      {/* ── Invite ── */}
      <section className="abox aqua">
        <header className="abox-h"><h2>Invite a team member</h2></header>
        <form
          className="abox-b invite-form"
          onSubmit={e => {
            e.preventDefault()
            run(() => inviteUser(form), () => setForm({ name: '', email: '', role: 'advisor' }))
          }}
        >
          <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Aina" /></label>
          <label>Email<input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="aina@example.com" /></label>
          <label>Role
            <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as Role })}>
              {roleChoices.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <button className="btn" type="submit" disabled={pending || !form.name || !form.email}>
            {pending ? 'Working…' : 'Create invite link'}
          </button>
          <p className="cap invite-blurb">{ROLE_LABEL[form.role]}: {ROLE_BLURB[form.role]}</p>
        </form>
      </section>

      {/* ── Team table ── */}
      <section className="abox green">
        <header className="abox-h"><h2>Team members</h2><span className="abox-count">{team.length}</span></header>
        <div className="abox-b flush">
          <table className="tbl admin-tbl">
            <thead>
              <tr><th>Name</th><th>Display name</th><th>Email</th><th>Role</th><th>Advisor in reports</th><th>Status</th><th>Last login</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {team.map(u => {
                const me = u.id === meId
                const locked = me || !canManageUser(meRole, u.role)   // Managers can't touch Owners
                return (
                  <tr key={u.id}>
                    <td data-label="Name"><b>{u.name || '—'}</b>{me ? <span className="you"> (you)</span> : null}</td>
                    <td data-label="Display name">
                      {meRole === 'owner' ? (
                        <input
                          className="role-select"
                          style={{ width: 140 }}
                          defaultValue={u.display_name ?? ''}
                          placeholder={u.name || 'Display name'}
                          aria-label={`Display name for ${u.name || u.email}`}
                          disabled={pending}
                          onBlur={e => {
                            const v = e.currentTarget.value.trim()
                            if (v !== (u.display_name ?? '')) run(() => setDisplayName(u.id, v))
                          }}
                          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                        />
                      ) : (
                        u.display_name || '—'
                      )}
                    </td>
                    <td data-label="Email">{u.email}</td>
                    <td data-label="Role">
                      {locked ? (
                        ROLE_LABEL[u.role] ?? u.role
                      ) : (
                        <select
                          className="role-select"
                          value={u.role}
                          disabled={pending}
                          onChange={e => run(() => changeRole(u.id, e.target.value))}
                          aria-label={`Role for ${u.name || u.email}`}
                        >
                          {roleChoices.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                      )}
                    </td>
                    <td data-label="Advisor in reports">
                      {locked && !me ? (
                        advLabel(u.advisor_name)
                      ) : (
                        <select
                          className="role-select"
                          value={u.advisor_name ?? ''}
                          disabled={pending}
                          onChange={e => run(() => setAdvisorName(u.id, e.target.value))}
                          aria-label={`Advisor name for ${u.name || u.email}`}
                        >
                          <option value="">— not linked —</option>
                          {u.advisor_name && !advisors.some(a => a.value.toUpperCase() === u.advisor_name!.toUpperCase()) ? <option value={u.advisor_name}>{u.advisor_name}</option> : null}
                          {advisors.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                        </select>
                      )}
                      {u.role === 'advisor' && !u.advisor_name ? <span className="cap" style={{ display: 'block' }}>Link to see their data</span> : null}
                    </td>
                    <td data-label="Status"><span className={`pill st-${u.status}`}>{u.status}</span></td>
                    <td data-label="Last login">{when(u.last_login_at)}</td>
                    <td data-label="Actions">
                      {locked ? (
                        <span className="cap">{me ? '—' : 'Protected'}</span>
                      ) : confirmRemove === u.id ? (
                        <span className="row-actions">
                          <span className="cap">Remove {u.name || u.email}?</span>
                          <button type="button" className="mini danger" disabled={pending}
                            onClick={() => run(() => removeUser(u.id), () => setConfirmRemove(null))}>Yes, remove</button>
                          <button type="button" className="mini" onClick={() => setConfirmRemove(null)}>Cancel</button>
                        </span>
                      ) : (
                        <span className="row-actions">
                          {u.status !== 'disabled' ? (
                            <button type="button" className="mini" disabled={pending} onClick={() => run(() => newLink(u.id))}>
                              {u.status === 'invited' ? 'New invite link' : 'Reset password link'}
                            </button>
                          ) : null}
                          <button type="button" className="mini warn" disabled={pending}
                            onClick={() => run(() => setDisabled(u.id, u.status !== 'disabled'))}>
                            {u.status === 'disabled' ? 'Enable' : 'Disable'}
                          </button>
                          <button type="button" className="mini danger" disabled={pending} onClick={() => setConfirmRemove(u.id)}>Remove</button>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Role guide ── */}
      <section className="abox yellow">
        <header className="abox-h"><h2>What each role can do</h2></header>
        <div className="abox-b">
          <ul className="role-guide">
            {ROLES.map(r => <li key={r}><b>{ROLE_LABEL[r]}</b> — {ROLE_BLURB[r]}</li>)}
          </ul>
        </div>
      </section>

      {/* ── Activity log ── */}
      <section className="abox red">
        <header className="abox-h"><h2>Activity log</h2><span className="abox-count">last {activity.length}</span></header>
        <div className="abox-b flush">
          {activity.length === 0 ? (
            <p className="cap" style={{ padding: 14 }}>Nothing yet.</p>
          ) : (
            <ul className="activity">
              {activity.map(a => (
                <li key={a.id} className={a.action === 'login_failed' || a.action === 'login_blocked' ? 'warn' : ''}>
                  <span className="act-when">{when(a.at)}</span>
                  <span className="act-what"><b>{shownName(a.user_email)}</b> {(ACTION_TEXT[a.action] ?? (() => a.action))(a.detail ?? {})}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  )
}
