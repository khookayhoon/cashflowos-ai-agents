'use client'

// Stock tab › Add a car that no Toyota report shows yet (D2D bought from another dealer, or a car
// pending transfer with only a Seq#). Owner / Manager. Replaces the extra rows of the FDP N sheet.
// Model code, Colour and Booking RCO# are dropdowns; picking a booking fills in its model + colour.
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addManualCar } from '@/app/stock/actions'
import { PLAN_TYPES } from '@/lib/plan-types'

export type ModelOpt = { code: string; label: string }
export type BookingOpt = { rco_no: string; model_code: string | null; colour: string | null; customer: string | null; sa: string | null; date: string | null }

export default function ManualCarForm({ outlets, defaultMonth, models, colours, bookings }: {
  outlets: { code: string; name: string | null }[]
  defaultMonth: string
  models: ModelOpt[]
  colours: { code: string; models: string[] }[] // colour codes seen in Toyota's reports, and on which models
  bookings: BookingOpt[]                          // open bookings with no car yet (STM)
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const blank = { type: 'D2D', from: '', month: defaultMonth, seq: '', model_code: '', colour: '', chassis: '', rco_no: '' }
  const [f, setF] = useState(blank)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const pickBooking = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const b = bookings.find(x => x.rco_no === e.target.value)
    setF({ ...f, rco_no: e.target.value, model_code: b?.model_code ?? f.model_code, colour: b?.colour ?? f.colour })
  }
  // Colours for the chosen model first (then every other colour); bookings for the chosen model only.
  const colourOpts = useMemo(() => {
    const forModel = f.model_code ? colours.filter(c => c.models.includes(f.model_code)) : []
    const rest = colours.filter(c => !forModel.includes(c))
    return { forModel, rest }
  }, [colours, f.model_code])
  const bookingOpts = f.model_code ? bookings.filter(b => !b.model_code || b.model_code === f.model_code || b.rco_no === f.rco_no) : bookings
  const save = () => start(async () => {
    const r = await addManualCar(f)
    setMsg(r.ok ? null : r.message)
    if (r.ok) { setOpen(false); setF({ ...blank, type: f.type, from: f.from, month: f.month }); router.refresh() }
  })

  if (!open) return <button type="button" className="btn sm" onClick={() => setOpen(true)}>+ Add a car not in Toyota’s reports</button>
  return (
    <form className="manual-car" onSubmit={e => { e.preventDefault(); save() }}>
      <p className="cap" style={{ margin: '0 0 6px' }}>For a D2D car or a car pending transfer that no Toyota report shows yet. KKH OS checks it against TOTAL_STOCK, FDPDetails and STM, and switches to Toyota’s row when the car shows up there (same chassis, booking or Seq#), keeping the Type / From you set here.</p>
      <div className="manual-grid">
        <label>Type<select value={f.type} onChange={set('type')} required>{PLAN_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>From outlet<select value={f.from} onChange={set('from')} required><option value="">Choose…</option>{outlets.map(o => <option key={o.code} value={o.code}>{o.code}{o.name ? ` — ${o.name}` : ''}</option>)}</select></label>
        <label>Month<input type="month" value={f.month} onChange={set('month')} required /></label>
        <label>Seq#<input value={f.seq} onChange={set('seq')} maxLength={12} placeholder="e.g. 5701" /></label>
        <label>Booking RCO#
          <select value={f.rco_no} onChange={pickBooking}>
            <option value="">Not booked yet</option>
            {bookingOpts.map(b => <option key={b.rco_no} value={b.rco_no}>{b.rco_no} · {b.customer ?? '—'} · {b.sa ?? '—'}{b.model_code ? ` · ${b.model_code}` : ''}{b.colour ? ` ${b.colour}` : ''}</option>)}
          </select>
        </label>
        <label>Model code
          <select value={f.model_code} onChange={set('model_code')} required={!f.rco_no}>
            <option value="">Choose…</option>
            {models.map(m => <option key={m.code} value={m.code}>{m.code}{m.label ? ` — ${m.label}` : ''}</option>)}
          </select>
        </label>
        <label>Colour
          <select value={f.colour} onChange={set('colour')}>
            <option value="">Choose…</option>
            {colourOpts.forModel.length ? <optgroup label="Seen on this model">{colourOpts.forModel.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}</optgroup> : null}
            <optgroup label={colourOpts.forModel.length ? 'Other colours' : 'Colours'}>{colourOpts.rest.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}</optgroup>
          </select>
        </label>
        <label>Chassis<input value={f.chassis} onChange={set('chassis')} maxLength={25} placeholder="if known" /></label>
      </div>
      <div className="stag-btns">
        <button type="submit" className="btn sm" disabled={pending}>{pending ? 'Checking…' : 'Add car'}</button>
        <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
        {msg ? <span className="err">{msg}</span> : null}
      </div>
    </form>
  )
}
