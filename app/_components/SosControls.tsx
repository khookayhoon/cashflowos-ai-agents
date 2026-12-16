'use client'

// Leads tab › SOS queue: Owner / Manager press "Under evaluation", then reply (counter-offer / decline).
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { evaluateSos, replySos } from '@/app/sos/actions'

export default function SosControls({ id, status }: { id: number; status: string }) {
  const [replying, setReplying] = useState(false)
  const [decision, setDecision] = useState<'counter' | 'decline'>('counter')
  const [amount, setAmount] = useState('')
  const [message, setMessage] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const run = (f: () => Promise<{ ok: boolean; message: string }>) => start(async () => {
    const r = await f()
    setMsg(r.ok ? null : r.message)
    if (r.ok) { setReplying(false); router.refresh() }
  })

  if (!replying) {
    return (
      <div className="sos-ctl">
        {status === 'open' ? <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => evaluateSos(id))}>Under evaluation</button> : null}
        <button type="button" className="btn ghost sm" onClick={() => setReplying(true)}>Reply</button>
        {msg ? <span className="pct-behind">{msg}</span> : null}
      </div>
    )
  }
  return (
    <div className="lead-upd">
      <label>Decision
        <select value={decision} onChange={e => setDecision(e.target.value as 'counter' | 'decline')}>
          <option value="counter">Counter-offer</option>
          <option value="decline">Decline</option>
        </select>
      </label>
      {decision === 'counter' ? <label>Approved discount (RM) *<input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" maxLength={12} placeholder="e.g. 4000" /></label> : null}
      <label className="wide">{decision === 'counter' ? 'Counter-offer details for the SA *' : 'Reason *'}
        <input value={message} onChange={e => setMessage(e.target.value)} maxLength={500} placeholder={decision === 'counter' ? 'e.g. RM 4,000 + free tint; close by Friday' : 'e.g. Below cost — offer service package instead'} />
      </label>
      <div className="lead-upd-btns">
        <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => replySos({ id, decision, amount, message }))}>{pending ? 'Sending…' : 'Send reply'}</button>
        <button type="button" className="btn ghost sm" onClick={() => setReplying(false)}>Cancel</button>
        {msg ? <span className="pct-behind">{msg}</span> : null}
      </div>
    </div>
  )
}
