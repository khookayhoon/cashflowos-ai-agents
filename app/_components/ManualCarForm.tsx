'use client'

// Stock tab › Add a car that no Toyota report shows yet (D2D bought from another dealer, or a car
// pending transfer with only a Seq#). Owner / Manager. Replaces the extra rows of the FDP N sheet.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addManualCar } from '@/app/stock/actions'
import { PLAN_TYPES } from '@/lib/plan-types'

export default function ManualCarForm({ outlets, defaultMonth }: { outlets: { code: string; name: string | null }[]; defaultMonth: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ type: 'D2D', from: '', month: defaultMonth, seq: '', model_code: '', colour: '', chassis: '', rco_no: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const save = () => start(async () => {
    const r = await addManualCar(f)
    setMsg(r.ok ? null : r.message)
    if (r.ok) { setOpen(false); setF({ ...f, seq: '', model_code: '', colour: '', chassis: '', rco_no: '' }); router.refresh() }
  })

  if (!open) return <button type="button" className="btn sm" onClick={() => setOpen(true)}>+ Add a car not in Toyota’s reports</button>
  return (
    <form className="manual-car" onSubmit={e => { e.preventDefault(); save() }}>
      <p className="cap" style={{ margin: '0 0 6px' }}>For a D2D car or a car pending transfer that no Toyota report shows yet. When Toyota’s report shows it (same chassis, or same month + Seq#), the Stock tab switches to Toyota’s row and keeps the Type / From you set here.</p>
      <div className="manual-grid">
        <label>Type<select value={f.type} onChange={set('type')} required>{PLAN_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>From outlet<select value={f.from} onChange={set('from')} required><option value="">Choose…</option>{outlets.map(o => <option key={o.code} value={o.code}>{o.code}{o.name ? ` — ${o.name}` : ''}</option>)}</select></label>
        <label>Month<input type="month" value={f.month} onChange={set('month')} required /></label>
        <label>Seq#<input value={f.seq} onChange={set('seq')} maxLength={12} placeholder="e.g. 5701" /></label>
        <label>Chassis<input value={f.chassis} onChange={set('chassis')} maxLength={25} placeholder="if known" /></label>
        <label>Model code<input value={f.model_code} onChange={set('model_code')} maxLength={30} placeholder="e.g. ZVG10R-JHXEBE3B" /></label>
        <label>Colour<input value={f.colour} onChange={set('colour')} maxLength={10} placeholder="e.g. 1D4" /></label>
        <label>Booking RCO#<input value={f.rco_no} onChange={set('rco_no')} maxLength={20} placeholder="if booked" /></label>
      </div>
      <div className="stag-btns">
        <button type="submit" className="btn sm" disabled={pending}>{pending ? 'Saving…' : 'Add car'}</button>
        <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
        {msg ? <span className="err">{msg}</span> : null}
      </div>
    </form>
  )
}
