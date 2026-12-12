'use client'
import { useState } from 'react'

export default function SetPasswordForm({
  token, kind, name, email,
}: { token: string; kind: 'invite' | 'reset'; name: string; email: string }) {
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (pw !== confirm) return setError("The two passwords don't match.")
    setBusy(true)
    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: pw }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok && body.ok) {
        window.location.href = '/'
        return
      }
      setError(body.message || 'Something went wrong. Try again.')
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <h1 className="ph" style={{ fontSize: 18 }}>
        {kind === 'invite' ? `Welcome${name ? `, ${name}` : ''}!` : 'Choose a new password'}
      </h1>
      <p className="cap" style={{ margin: '4px 0 16px' }}>
        {kind === 'invite' ? 'Choose a password for your login ' : 'New password for '}
        <b>{email}</b>. You&apos;ll use your email and this password to log in.
      </p>
      <input className="login-input" type="email" value={email} readOnly autoComplete="username" />
      <input className="login-input" type="password" autoComplete="new-password" placeholder="Password (8+ characters)"
        value={pw} onChange={e => setPw(e.target.value)} autoFocus />
      <input className="login-input" type="password" autoComplete="new-password" placeholder="Type it again"
        value={confirm} onChange={e => setConfirm(e.target.value)} />
      {error ? <p className="login-error">{error}</p> : null}
      <button className="btn" type="submit" disabled={busy || !pw || !confirm} style={{ width: '100%', marginTop: 12 }}>
        {busy ? 'Saving…' : 'Save password & log in'}
      </button>
    </form>
  )
}
