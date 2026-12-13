'use client'

// Stock tab › RCO/Outlet cell for Owner/Manager: tag a matching booking, or mark the car
// as a transfer out (swap out / D2D out → outlet + note). Calls app/stock/actions.ts.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { tagCar, untagCar, type TagResult } from '@/app/stock/actions'
import type { TagKind } from '@/lib/dealer/stock-list'

export type BookingOption = { rco_no: string; label: string }

export default function StockTagCell({ carKey, options, outlets, current }: {
  carKey: string
  options: BookingOption[]
  outlets: { code: string; name: string | null }[]
  current: { kind: TagKind; rco_no: string | null; outlet: string | null; note: string | null } | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'order' | 'out'>(options.length ? 'order' : 'out')
  const [rco, setRco] = useState(options[0]?.rco_no ?? '')
  const [outKind, setOutKind] = useState<'swap_out' | 'd2d_out'>('swap_out')
  const [outlet, setOutlet] = useState(outlets[0]?.code ?? '')
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<TagResult | null>(null)

  const run = (fn: () => Promise<TagResult>) => start(async () => {
    try {
      const r = await fn()
      setMsg(r)
      if (r.ok) { setOpen(false); router.refresh() }
    } catch (e: any) { setMsg({ ok: false, message: e?.message || 'Something went wrong — refresh and try again.' }) }
  })

  if (current) {
    return (
      <span className="stag">
        {current.kind === 'order'
          ? <span className="pill pending" title="Tagged in KKH OS">{current.rco_no} · KKH</span>
          : <span className="pill rejected" title={current.note ?? ''}>{current.outlet} · {current.kind === 'swap_out' ? 'Swap out' : 'D2D out'}</span>}
        {current.note && current.kind === 'order' ? <span className="dt-sub">{current.note}</span> : null}
        <button type="button" className="linkbtn" disabled={pending} onClick={() => run(() => untagCar(carKey))}>{pending ? '…' : 'Remove'}</button>
        {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
      </span>
    )
  }

  if (!open) {
    return (
      <span className="stag">
        <button type="button" className="btn sm ghost" onClick={() => setOpen(true)}>Tag{options.length ? ` (${options.length})` : ''}…</button>
        {msg?.ok ? <span className="dt-sub">{msg.message}</span> : null}
      </span>
    )
  }

  return (
    <form className="stag-form" onSubmit={e => {
      e.preventDefault()
      run(() => (mode === 'order' ? tagCar({ carKey, kind: 'order', rcoNo: rco, note }) : tagCar({ carKey, kind: outKind, outlet, note })))
    }}>
      <div className="stag-modes">
        <label><input type="radio" checked={mode === 'order'} onChange={() => setMode('order')} disabled={!options.length} /> Booking</label>
        <label><input type="radio" checked={mode === 'out'} onChange={() => setMode('out')} /> Transfer out</label>
      </div>
      {mode === 'order' ? (
        options.length ? (
          <select aria-label="Booking" value={rco} onChange={e => setRco(e.target.value)}>
            {options.map(o => <option key={o.rco_no} value={o.rco_no}>{o.label}</option>)}
          </select>
        ) : <span className="muted">No open booking matches this model code, colour &amp; opt accy.</span>
      ) : (
        <>
          <select aria-label="Transfer type" value={outKind} onChange={e => setOutKind(e.target.value as 'swap_out' | 'd2d_out')}>
            <option value="swap_out">Swap out</option>
            <option value="d2d_out">D2D out</option>
          </select>
          {outlets.length ? (
            <select aria-label="To outlet" value={outlet} onChange={e => setOutlet(e.target.value)}>
              {outlets.map(o => <option key={o.code} value={o.code}>{o.code}{o.name ? ` — ${o.name}` : ''}</option>)}
            </select>
          ) : <span className="muted">Add outlets in Master Reference › Outlets, then sync.</span>}
        </>
      )}
      <input aria-label="Note" placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} maxLength={200} />
      <div className="stag-btns">
        <button type="submit" className="btn sm" disabled={pending || (mode === 'order' ? !options.length : !outlets.length)}>{pending ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
    </form>
  )
}
