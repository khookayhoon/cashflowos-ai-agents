'use client'

// Disbursement › per financed car: Delivered date, document checklist, Submitted-to-bank date.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveDisbStep } from '@/app/cash-in/actions'

export default function DisbSteps({ chassis, delivered, submitted, docs, docList, editable }: {
  chassis: string; delivered: string | null; submitted: string | null; docs: Record<string, boolean>
  docList: { key: string; label: string }[]; editable: boolean
}) {
  const [d, setD] = useState(delivered ?? '')
  const [s, setS] = useState(submitted ?? '')
  const [dc, setDc] = useState<Record<string, boolean>>(docs)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const dirty = d !== (delivered ?? '') || s !== (submitted ?? '') || docList.some(x => !!dc[x.key] !== !!docs[x.key])
  if (!editable) {
    return (
      <span className="disb-ro">
        Delivered {delivered ?? '—'} · docs {docList.filter(x => docs[x.key]).length}/{docList.length} · submitted {submitted ?? '—'}
      </span>
    )
  }
  return (
    <div className="disb-steps">
      <label>Delivered<input type="date" value={d} onChange={e => setD(e.target.value)} /></label>
      <fieldset>
        <legend>Documents</legend>
        {docList.map(x => (
          <label key={x.key} className="chk"><input type="checkbox" checked={!!dc[x.key]} onChange={e => setDc(p => ({ ...p, [x.key]: e.target.checked }))} /> {x.label}</label>
        ))}
      </fieldset>
      <label>Submitted to bank<input type="date" value={s} onChange={e => setS(e.target.value)} /></label>
      <span className="disb-btns">
        <button type="button" className="btn sm" disabled={!dirty || pending} onClick={() => start(async () => {
          const r = await saveDisbStep({ chassis, delivered_on: d, submitted_on: s, docs: dc })
          setMsg(r.ok ? 'Saved' : r.message)
          if (r.ok) router.refresh()
        })}>{pending ? 'Saving…' : 'Save'}</button>
        {msg ? <span className={msg === 'Saved' ? 'pct-ok' : 'pct-behind'}>{msg}</span> : null}
      </span>
    </div>
  )
}
