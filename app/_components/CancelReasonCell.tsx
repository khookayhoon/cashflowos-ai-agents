'use client'

// Orders › Cancelled this month: the SA picks why the order was cancelled.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setCancelReason } from '@/app/orders/actions'

export default function CancelReasonCell({ rcoNo, reason, reasons, editable }: { rcoNo: string; reason: string | null; reasons: readonly string[]; editable: boolean }) {
  const [v, setV] = useState(reason ?? '')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  if (!editable) return reason ? <span>{reason}</span> : <span className="neg">Not given yet</span>
  return (
    <span className="comm-in">
      <select value={v} disabled={pending} onChange={e => {
        const nv = e.target.value
        setV(nv)
        if (!nv) return
        start(async () => { const r = await setCancelReason({ rcoNo, reason: nv }); setMsg(r.ok ? 'Saved' : r.message); if (r.ok) router.refresh() })
      }}>
        <option value="">Choose the reason…</option>
        {reasons.map(r => <option key={r} value={r}>{r}</option>)}
      </select>
      {msg ? <span className={msg === 'Saved' ? 'pct-ok' : 'pct-behind'}>{msg}</span> : null}
    </span>
  )
}
