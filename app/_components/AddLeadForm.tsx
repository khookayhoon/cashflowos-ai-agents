'use client'

// "Add a lead" form — on the advisor Dashboard and the Leads tab. Advisors' leads
// are tagged to them automatically; Owner / Manager / Executive pick the advisor.
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import { addLead, type LeadResult } from '@/app/leads/actions'

// Same list as lib/leads MODEL_CHOICES (the Stock / Sales model groups).
const MODELS = ['Vios', 'Yaris', 'Yaris Cross', 'Cross', 'Veloz', 'Hilux', 'Others']

export default function AddLeadForm({ sources, advisors, activities = [], startOpen = false }: {
  sources: readonly string[]
  advisors?: string[] // only for non-advisors: who the lead belongs to
  activities?: { id: number; label: string }[] // recent / current activities a lead can come from
  startOpen?: boolean
}) {
  const [open, setOpen] = useState(startOpen)
  const [state, action, pending] = useActionState<LeadResult | null, FormData>(addLead, null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) formRef.current?.reset() }, [state])

  if (!open) {
    return (
      <div className="lead-add-bar">
        <button type="button" className="btn" onClick={() => setOpen(true)}>＋ Add a lead</button>
        {state?.ok ? <span className="pct-ok">{state.message}</span> : null}
      </div>
    )
  }

  return (
    <section className="abox lead-form">
      <header className="abox-h">
        <h2>Add a lead</h2>
        <button type="button" className="abox-x" aria-label="Close" onClick={() => setOpen(false)} style={{ position: 'static' }}>×</button>
      </header>
      <form ref={formRef} onSubmit={e => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)) }} className="abox-b lead-grid">
        {advisors ? (
          <label>Advisor *
            <select name="advisor" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {advisors.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        ) : null}
        <label>Customer name *<input name="name" required maxLength={80} autoComplete="off" /></label>
        <label>Phone *<input name="phone" required inputMode="tel" maxLength={30} placeholder="012-345 6789" autoComplete="off" /></label>
        <label>Model interested *
          <select name="model" defaultValue="" required>
            <option value="" disabled>Choose…</option>
            {MODELS.map(mo => <option key={mo} value={mo}>{mo}</option>)}
          </select>
        </label>
        <label>Source *
          <select name="source" defaultValue="">
            <option value="">— (or pick the activity)</option>
            {sources.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        {activities.length ? (
          <label>From activity
            <select name="activity_id" defaultValue="">
              <option value="">— Not from an activity</option>
              {activities.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </label>
        ) : null}
        <label>Next step *<input name="next" required maxLength={120} placeholder="e.g. Test drive, send quotation" /></label>
        <label>Follow up by *<input name="follow_up" type="date" required /></label>
        <label className="wide">Notes<textarea name="notes" maxLength={500} rows={2} /></label>
        {state?.duplicate ? (
          <label className="wide chk-row"><input type="checkbox" name="force" value="1" /> Add anyway — it’s a different person</label>
        ) : null}
        <div className="wide lead-actions">
          <button type="submit" className="btn" disabled={pending}>{pending ? 'Saving…' : 'Save lead'}</button>
          {state ? <span className={state.ok ? 'pct-ok' : 'pct-behind'}>{state.message}</span> : null}
        </div>
      </form>
    </section>
  )
}
