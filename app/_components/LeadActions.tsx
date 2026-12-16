'use client'

// Leads tab › update one lead: move stage, set the next follow-up, mark lost (with reason),
// or link the signed order (RCO) when the stage is "Order signed".
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { updateLead } from '@/app/leads/actions'

export type RcoOption = { rco_no: string; label: string; suggested: boolean }

export default function LeadActions({ id, stage, followUp, next, stages, lostReasons, rcoOptions, rcoPending = false }: {
  id: number
  stage: string
  followUp: string | null
  next: string | null
  stages: { key: string; label: string }[]
  lostReasons: readonly string[]
  rcoOptions: RcoOption[]
  rcoPending?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [st, setSt] = useState(stage)
  const [fu, setFu] = useState(followUp ?? '')
  const [nx, setNx] = useState(next ?? '')
  const [reason, setReason] = useState('')
  const [outcome, setOutcome] = useState('')
  const suggested = rcoOptions.find(o => o.suggested)?.rco_no ?? ''
  const [rco, setRco] = useState(suggested)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  if (!open) return <button type="button" className={`btn sm${rcoPending ? '' : ' ghost'}`} onClick={() => setOpen(true)}>{rcoPending ? 'Link RCO' : 'Update'}</button>

  // Already "Order signed — RCO coming": only link the RCO.
  if (rcoPending) {
    return (
      <div className="lead-upd">
        <label className="wide">Signed order (RCO)
          <select value={rco} onChange={e => setRco(e.target.value)}>
            <option value="">{rcoOptions.length ? 'Choose the RCO…' : 'Not in the STM export yet — try after the next sync'}</option>
            {rcoOptions.map(o => <option key={o.rco_no} value={o.rco_no}>{o.suggested ? '★ ' : ''}{o.label}</option>)}
          </select>
        </label>
        <div className="lead-upd-btns">
          <button type="button" className="btn sm" disabled={pending || !rco} onClick={() => start(async () => {
            const r = await updateLead({ id, rco_no: rco })
            setMsg(r.ok ? null : r.message)
            if (r.ok) { setOpen(false); router.refresh() }
          })}>{pending ? 'Saving…' : 'Link'}</button>
          <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
          {msg ? <span className="pct-behind">{msg}</span> : null}
        </div>
      </div>
    )
  }

  const save = () => start(async () => {
    const r = await updateLead({
      id,
      stage: st !== stage ? st : undefined,
      follow_up: fu !== (followUp ?? '') ? fu : undefined,
      next: nx !== (next ?? '') ? nx : undefined,
      lost_reason: st === 'lost' ? reason : undefined,
      rco_no: st === 'order' ? rco : undefined,
      outcome,
    })
    setMsg(r.ok ? null : r.message)
    if (r.ok) { setOpen(false); router.refresh() }
  })

  return (
    <div className="lead-upd">
      <label className="wide">What happened at this follow-up *
        <input value={outcome} onChange={e => setOutcome(e.target.value)} maxLength={300} placeholder="e.g. Called — wants quotation for Hilux 2.4V, spouse to decide" />
      </label>
      <label>Stage
        <select value={st} onChange={e => setSt(e.target.value)}>
          {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </label>
      {st === 'lost' ? (
        <label>Why lost
          <select value={reason} onChange={e => setReason(e.target.value)}>
            <option value="">Choose…</option>
            {lostReasons.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      ) : null}
      {st === 'order' ? (
        <label>Signed order (RCO)
          <select value={rco} onChange={e => setRco(e.target.value)}>
            <option value="">Choose the RCO…</option>
            {rcoOptions.map(o => <option key={o.rco_no} value={o.rco_no}>{o.suggested ? '★ ' : ''}{o.label}</option>)}
            <option value="PENDING">RCO not in the system yet — link it after the next sync</option>
          </select>
        </label>
      ) : null}
      {st !== 'lost' && st !== 'order' ? (
        <>
          <label>Next follow-up *<input type="date" value={fu} onChange={e => setFu(e.target.value)} /></label>
          <label className="wide">Next step *<input value={nx} onChange={e => setNx(e.target.value)} maxLength={120} placeholder="e.g. Call back after payday" /></label>
        </>
      ) : null}
      <div className="lead-upd-btns">
        <button type="button" className="btn sm" disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
        {msg ? <span className="pct-behind">{msg}</span> : null}
      </div>
    </div>
  )
}
