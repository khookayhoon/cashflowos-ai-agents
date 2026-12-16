'use client'

// Activities tab › add / edit an activity. Owner / Manager / Executive pick the SA in charge;
// an Advisor's activity is always their own.
import { startTransition, useActionState, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { saveActivity, type ActivityResult } from '@/app/activities/actions'

export type ActivityFormValue = {
  id: number; name: string; type: string; date: string | null; end: string | null; place: string | null
  sa: string | null; models: string[]; budget: number | null; cost: number | null; status: string; notes: string | null
}

export default function ActivityForm({ types, models, advisors, edit, startOpen = false }: {
  types: { key: string; label: string }[]
  models: readonly string[]
  advisors?: string[] // only for non-advisors
  edit?: ActivityFormValue | null
  startOpen?: boolean
}) {
  const [open, setOpen] = useState(startOpen || !!edit)
  const [state, action, pending] = useActionState<ActivityResult | null, FormData>(saveActivity, null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok && !edit) formRef.current?.reset() }, [state, edit])

  if (!open) {
    return (
      <div className="lead-add-bar">
        <button type="button" className="btn" onClick={() => setOpen(true)}>＋ Add an activity</button>
        {state?.ok ? <span className="pct-ok">{state.message}</span> : null}
      </div>
    )
  }

  const v = edit
  return (
    <section className="abox lead-form">
      <header className="abox-h">
        <h2>{v ? `Edit activity — ${v.name}` : 'Add an activity'}</h2>
        {v
          ? <Link href="/activities" className="abox-x" aria-label="Close" style={{ position: 'static' }}>×</Link>
          : <button type="button" className="abox-x" aria-label="Close" onClick={() => setOpen(false)} style={{ position: 'static' }}>×</button>}
      </header>
      <form ref={formRef} onSubmit={e => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)) }} className="abox-b lead-grid" key={v?.id ?? 'new'}>
        {v ? <input type="hidden" name="id" value={v.id} /> : null}
        <label className="wide">Activity name *<input name="name" required maxLength={100} defaultValue={v?.name ?? ''} placeholder="e.g. Year-end roadshow — Mydin Melaka" autoComplete="off" /></label>
        <label>Type *
          <select name="type" required defaultValue={v?.type ?? ''}>
            <option value="" disabled>Choose…</option>
            {types.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
        <label>Status
          <select name="status" defaultValue={v?.status ?? 'planned'}>
            <option value="planned">Planned</option>
            <option value="done">Done</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
        <label>Start date *<input name="date" type="date" required defaultValue={v?.date ?? ''} /></label>
        <label>Last day <span className="muted">(multi-day)</span><input name="end" type="date" defaultValue={v?.end ?? ''} /></label>
        <label>Place<input name="place" maxLength={100} defaultValue={v?.place ?? ''} placeholder="e.g. Mydin MITC, showroom, Facebook" /></label>
        {advisors ? (
          <label>SA in charge
            <select name="sa" defaultValue={v?.sa ?? ''}>
              <option value="">— Whole team</option>
              {advisors.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        ) : null}
        <label>Budget (RM)<input name="budget" inputMode="decimal" maxLength={20} defaultValue={v?.budget ?? ''} placeholder="e.g. 1500" /></label>
        <label>Actual cost (RM)<input name="cost" inputMode="decimal" maxLength={20} defaultValue={v?.cost ?? ''} placeholder="fill in after" /></label>
        <fieldset className="wide act-models">
          <legend>Models pushed</legend>
          {models.map(mg => (
            <label key={mg} className="chk"><input type="checkbox" name="models" value={mg} defaultChecked={v?.models.includes(mg)} /> {mg}</label>
          ))}
        </fieldset>
        <label className="wide">Notes<textarea name="notes" maxLength={500} rows={2} defaultValue={v?.notes ?? ''} /></label>
        <div className="wide lead-actions">
          <button type="submit" className="btn" disabled={pending}>{pending ? 'Saving…' : v ? 'Save changes' : 'Save activity'}</button>
          {state ? <span className={state.ok ? 'pct-ok' : 'pct-behind'}>{state.message}</span> : null}
        </div>
      </form>
    </section>
  )
}
