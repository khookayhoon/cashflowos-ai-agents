'use client'

// Stock tab › Type cell (owner, 17 Dec 2026 — moved from the FDP N sheet into KKH OS).
// Shows the car's Type (FDP / SWAP / D2D, with CF- added automatically for earlier months).
// "auto" = worked out from Toyota's report; Owner/Manager can Edit it (Type, From outlet, Month).
// A car added by hand (not in any Toyota report) can be removed here too.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setCarPlan, clearCarPlan, removeManualCar, type TagResult } from '@/app/stock/actions'
import { PLAN_TYPES } from '@/lib/plan-types'

const pillOf = (t: string) => (/^CF/.test(t) ? 'paid' : /SWAP|D2D/.test(t) ? 'pending' : 'open')

export default function StockPlanCell({ carKey, current, shown, auto, defaultMonth, outlets, manualKey }: {
  carKey: string
  current: { type: string | null; from: string | null; month: string | null } | null
  shown?: string | null      // what to display, e.g. CF-SWAP
  auto?: boolean             // true = from Toyota's report, not set in KKH OS
  defaultMonth: string | null
  outlets: { code: string; name: string | null }[]
  manualKey?: string | null  // hand-added car → can be removed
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
    const label = shown ?? current?.type ?? null
    return label ? (
      <span className="stag">
        <span className={`pill ${pillOf(label)}`} title={auto ? 'From Toyota’s report — Edit if it’s a Swap or D2D' : manualKey ? 'Added by hand in KKH OS' : 'Set in KKH OS'}>{label}</span>
        <button type="button" className="linkbtn" onClick={() => setOpen(true)}>Edit</button>
        {manualKey ? <button type="button" className="linkbtn" disabled={pending} onClick={() => { if (confirm('Remove this hand-added car from the stock list?')) run(() => removeManualCar(manualKey)) }}>Remove</button> : null}
        {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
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
        {!auto && !manualKey ? <button type="button" className="linkbtn" disabled={pending} onClick={() => run(() => clearCarPlan(carKey))} title="Go back to what Toyota’s report says">Reset to Toyota</button> : null}
      </div>
      <span className="dt-sub">CF- is added by itself when the month is before this month.</span>
      {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
    </form>
  )
}
