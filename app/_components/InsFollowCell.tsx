'use client'

// Insurance Renewal › one policy: mark Renewed (insurer · cover note · premium) or Not renewing (reason).
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveInsFollowup, clearInsFollowup } from '@/app/insurance-renewal/actions'

const INSURERS = ['MSI', 'TOK', 'MAT', 'EGT', 'AGM', 'MNI', 'Other']
const REASONS = ['Renewed elsewhere (other agent / bank / online)', 'Car sold / transferred', 'Customer can’t be reached', 'Price too high', 'Other']

export type Follow = { outcome: string; insurer: string | null; cover_note: string | null; premium: number | null; reason: string | null; by_name: string | null } | null

export default function InsFollowCell({ k, follow, insurer, canEdit }: { k: string; follow: Follow; insurer: string | null; canEdit: boolean }) {
  const [mode, setMode] = useState<null | 'renewed' | 'not_renewing'>(null)
  const [ins, setIns] = useState(insurer && INSURERS.includes(insurer) ? insurer : 'MSI')
  const [cn, setCn] = useState('')
  const [prem, setPrem] = useState('')
  const [reason, setReason] = useState(REASONS[0])
  const [other, setOther] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) => start(async () => {
    const r = await fn()
    setMsg(r.ok ? null : r.message)
    if (r.ok) { setMode(null); router.refresh() }
  })

  if (follow) {
    return (
      <span className="ins-cell">
        {follow.outcome === 'renewed'
          ? <>Marked renewed{follow.insurer ? ` · ${follow.insurer}` : ''}{follow.cover_note ? ` · ${follow.cover_note}` : ''}{follow.premium != null ? ` · RM ${follow.premium.toLocaleString('en-MY')}` : ''}</>
          : <>Not renewing · {follow.reason}</>}
        {follow.by_name ? <span className="dt-sub">by {follow.by_name}</span> : null}
        {canEdit ? <button type="button" className="btn sm ghost" disabled={pending} onClick={() => run(() => clearInsFollowup({ key: k }))}>Undo</button> : null}
        {msg ? <span className="dt-sub warn-txt">{msg}</span> : null}
      </span>
    )
  }
  if (!canEdit) return <span className="muted">—</span>
  if (!mode) {
    return (
      <span className="ins-cell">
        <button type="button" className="btn sm" onClick={() => setMode('renewed')}>Renewed</button>{' '}
        <button type="button" className="btn sm ghost" onClick={() => setMode('not_renewing')}>Not renewing</button>
      </span>
    )
  }
  return (
    <span className="ins-cell ins-form">
      {mode === 'renewed' ? (
        <>
          <label>Insurer<select value={ins} onChange={e => setIns(e.target.value)}>{INSURERS.map(i => <option key={i}>{i}</option>)}</select></label>
          <label>Cover note<input value={cn} onChange={e => setCn(e.target.value)} maxLength={40} placeholder="e.g. E1631372" /></label>
          <label>Premium RM<input value={prem} onChange={e => setPrem(e.target.value)} inputMode="decimal" maxLength={12} placeholder="optional" /></label>
          <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => saveInsFollowup({ key: k, outcome: 'renewed', insurer: ins, cover_note: cn, premium: prem }))}>Save</button>
        </>
      ) : (
        <>
          <label>Why<select value={reason} onChange={e => setReason(e.target.value)}>{REASONS.map(r => <option key={r}>{r}</option>)}</select></label>
          {reason === 'Other' ? <label>Reason<input value={other} onChange={e => setOther(e.target.value)} maxLength={150} /></label> : null}
          <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => saveInsFollowup({ key: k, outcome: 'not_renewing', reason: reason === 'Other' ? other : reason }))}>Save</button>
        </>
      )}
      <button type="button" className="btn sm ghost" onClick={() => { setMode(null); setMsg(null) }}>Cancel</button>
      {msg ? <span className="dt-sub warn-txt">{msg}</span> : null}
    </span>
  )
}
