'use client'

// Stock tab › Type cell for a NEW car (not in the owner's FDP N sheet). Owner/Manager pick
// Type, From (outlet code) and Month. Month starts at the month the car arrived.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setCarPlan, clearCarPlan, type TagResult } from '@/app/stock/actions'
import { PLAN_TYPES } from '@/lib/plan-types'

export default function StockPlanCell({ carKey, current, defaultMonth, outlets }: {
  carKey: string
  current: { type: string | null; from: string | null; month: string | null } | null
  defaultMonth: string | null
  outlets: { code: string; name: string | null }[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [type, setType] = useState(current?.type ?? '')
  const [from, setFrom] = useState(current?.from ?? '')
  const [month, setMonth] = useState(current?.month ?? defaultMonth ?? '')
  const [msg, setMsg] = useState<TagResult | null>(null)

  const run = (fn: () => Promise<TagResult>) => start(async () => {
    try {
      const r = await fn()
      setMsg(r)
      if (r.ok) { setOpen(false); router.refresh() }
    } catch (e: any) { setMsg({ ok: false, message: e?.message || 'Something went wrong — refresh and try again.' }) }
  })

  if (!open) {
    return current?.type ? (
      <span className="stag">
        <span className="pill pending" title="Set in KKH OS">{current.type}</span>
        <button type="button" className="linkbtn" onClick={() => setOpen(true)}>Edit</button>
      </span>
    ) : (
      <button type="button" className="btn sm plan-set" onClick={() => setOpen(true)}>Set type…</button>
    )
  }

  return (
    <form className="stag-form" onSubmit={e => { e.preventDefault(); run(() => setCarPlan({ carKey, type, from, month })) }}>
      <select aria-label="Type" value={type} onChange={e => setType(e.target.value)} required>
        <option value="">Type…</option>
        {PLAN_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
      <select aria-label="From outlet" value={from} onChange={e => setFrom(e.target.value)} required>
        <option value="">From outlet…</option>
        {outlets.map(o => <option key={o.code} value={o.code}>{o.code}{o.name ? ` — ${o.name}` : ''}</option>)}
      </select>
      <input aria-label="Month" type="month" value={month} onChange={e => setMonth(e.target.value)} required />
      <div className="stag-btns">
        <button type="submit" className="btn sm" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
        {current?.type ? <button type="button" className="linkbtn" disabled={pending} onClick={() => run(() => clearCarPlan(carKey))}>Clear</button> : null}
      </div>
      {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
    </form>
  )
}
