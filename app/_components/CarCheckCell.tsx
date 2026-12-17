'use client'

// Stock › N-month list: PDS (Pre-Delivery Service) and LSVM (Long Storage Vehicle Maintenance) tick boxes.
// Owner / Manager / Executive tick; everyone else sees the state.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setCarCheck } from '@/app/stock/actions'

type Check = { on: string; by: string | null } | null
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`

export default function CarCheckCell({ chassis, pds, lsvm, lsvmDue, alert, canEdit }: {
  chassis: string
  pds: Check
  lsvm: Check
  lsvmDue: boolean // stored > 3 months: LSVM needed before a new buyer takes it
  alert: 'pds' | 'lsvm' | null
  canEdit: boolean
}) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const flip = (kind: 'pds' | 'lsvm', on: boolean) => start(async () => {
    const r = await setCarCheck({ chassis, kind, on })
    setMsg(r.ok ? null : r.message)
    if (r.ok) router.refresh()
  })
  const box = (kind: 'pds' | 'lsvm', label: string, v: Check, disabled: boolean, title: string) => (
    <label className={`chk${alert === kind ? ' chk-alert' : ''}`} title={v ? `${title} — ticked ${dmy(v.on)}${v.by ? ` by ${v.by}` : ''}` : title}>
      <input type="checkbox" checked={!!v} disabled={!canEdit || pending || disabled} onChange={e => flip(kind, e.target.checked)} />
      {label}{v ? <span className="dt-sub">{dmy(v.on)}</span> : null}
    </label>
  )
  return (
    <span className="chk-cell">
      {box('pds', 'PDS', pds, false, 'Pre-Delivery Service — quick check by Service after arrival, before hand-over')}
      {box('lsvm', 'LSVM', lsvm, !pds && !lsvm, 'Long Storage Vehicle Maintenance — PDS done and stored > 3 months; check again before a new buyer takes it')}
      {alert === 'pds' ? <span className="dt-sub warn-txt">⚠️ Under register — PDS not done</span> : null}
      {alert === 'lsvm' ? <span className="dt-sub warn-txt">⚠️ Under register — stored &gt; 3 months, LSVM not done</span> : null}
      {!alert && lsvmDue && pds && !lsvm ? <span className="dt-sub">Stored &gt; 3 months — LSVM before a new buyer</span> : null}
      {msg ? <span className="dt-sub warn-txt">{msg}</span> : null}
    </span>
  )
}
