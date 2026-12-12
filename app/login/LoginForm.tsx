'use client'
import { useState } from 'react'

// Email + password login, or (first run only) the Owner setup form.
export default function LoginForm({ setup, problem }: { setup: boolean; problem?: string }) {
  const [f, setF] = useState({ passcode: '', name: '', email: '', password: '', confirm: '' })
  const [error, setError] = useState(problem ?? '')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (setup && f.password !== f.confirm) return setError("The two passwords don't match.")
    setBusy(true)
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          setup
            ? { mode: 'setup', passcode: f.passcode, name: f.name, email: f.email, password: f.password }
            : { mode: 'login', email: f.email, password: f.password },
        ),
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
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="brand" style={{ marginBottom: 8 }}>
          <img className="logo" src="/icons/logo.svg" alt="" aria-hidden="true" /> KKH OS
        </div>
        {setup ? (
          <>
            <h1 className="ph" style={{ fontSize: 18 }}>First-time setup</h1>
            <p className="cap" style={{ margin: '4px 0 16px' }}>
              Enter the old app passcode one last time, then create your Owner login. After this the passcode stops working.
            </p>
            <input className="login-input" type="password" autoComplete="off" placeholder="Old app passcode"
              value={f.passcode} onChange={set('passcode')} autoFocus />
            <input className="login-input" type="text" autoComplete="name" placeholder="Your name"
              value={f.name} onChange={set('name')} />
          </>
        ) : (
          <>
            <h1 className="ph" style={{ fontSize: 18 }}>Log in</h1>
            <p className="cap" style={{ margin: '4px 0 16px' }}>Use the email and password you set up.</p>
          </>
        )}
        <input className="login-input" type="email" autoComplete="email" placeholder="Email"
          value={f.email} onChange={set('email')} autoFocus={!setup} />
        <input className="login-input" type="password" autoComplete={setup ? 'new-password' : 'current-password'}
          placeholder={setup ? 'Choose a password (8+ characters)' : 'Password'} value={f.password} onChange={set('password')} />
        {setup ? (
          <input className="login-input" type="password" autoComplete="new-password" placeholder="Type the password again"
            value={f.confirm} onChange={set('confirm')} />
        ) : null}
        {error ? <p className="login-error">{error}</p> : null}
        <button className="btn" type="submit" disabled={busy || !f.email || !f.password} style={{ width: '100%', marginTop: 12 }}>
          {busy ? 'Checking…' : setup ? 'Create my Owner account' : 'Log in'}
        </button>
        {!setup ? (
          <p className="cap" style={{ marginTop: 12 }}>Forgot your password? Ask the owner for a reset link.</p>
        ) : null}
      </form>
    </div>
  )
}
