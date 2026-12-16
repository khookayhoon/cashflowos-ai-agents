'use client'

// Disbursement › special case: Owner / Manager / Executive switch the SA's follow-up timer off (with reason).
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setNoTimer } from '@/app/cash-in/actions'

export default function NoTimerToggle({ chassis, off, reason }: { chassis: string; off: boolean; reason: string | null }) {
  const [open, setOpen] = useState(false)
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const run = (o: boolean) => start(async () => { const r = await setNoTimer({ chassis, off: o, reason: why }); setMsg(r.ok ? null : r.message); if (r.ok) { setOpen(false); router.refresh() } })
  if (off) return <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(false)} title={reason ?? ''}>Turn timer back on</button>
  if (!open) return <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>No timer (special case)</button>
  return (
    <span className="comm-in">
      <input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} placeholder="Why — e.g. company fleet, bank pays monthly" style={{ width: 220 }} />
      <button type="button" className="btn sm" disabled={pending} onClick={() => run(true)}>Switch off</button>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
      {msg ? <span className="pct-behind">{msg}</span> : null}
    </span>
  )
}
