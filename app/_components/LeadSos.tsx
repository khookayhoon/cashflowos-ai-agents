'use client'

// Leads tab › 🆘 SOS — the SA asks management for help on a tough discount case.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function LeadSos({ leadId, ourDiscount }: { leadId: number; ourDiscount?: number | null }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const ref = useRef<HTMLFormElement>(null)
  const router = useRouter()

  if (!open) return <button type="button" className="btn sm sos-btn" onClick={() => setOpen(true)}>🆘 SOS</button>

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      const res = await fetch('/api/sos', { method: 'POST', body: new FormData(e.currentTarget) })
      const j = await res.json().catch(() => ({ ok: false, message: 'Could not send.' }))
      setMsg({ ok: !!j.ok, text: j.message })
      if (j.ok) { setOpen(false); router.refresh() }
    } catch { setMsg({ ok: false, text: 'Could not send — check the connection.' }) } finally { setBusy(false) }
  }

  return (
    <form ref={ref} onSubmit={submit} className="lead-upd sos-form">
      <input type="hidden" name="lead_id" value={leadId} />
      <p className="wide sos-title">🆘 Ask management for help — tough discount case</p>
      <label>Customer’s area / town *<input name="area" required maxLength={60} placeholder="e.g. Ayer Keroh" /></label>
      <label>Customer went first to *
        <select name="first_approach" required defaultValue=""><option value="" disabled>Choose…</option><option value="us">Us (Hiewa)</option><option value="competitor">The competitor</option></select>
      </label>
      <label className="wide">Dealer that undercut us (outlet) *<input name="competitor" required maxLength={80} placeholder="e.g. Toyota UMW Ayer Keroh / Honda Melaka" /></label>
      <label>Brand<input name="competitor_brand" maxLength={30} placeholder="Toyota / Honda / Proton…" /></label>
      <label>Their discount (RM)<input name="their_discount" inputMode="decimal" maxLength={12} placeholder="e.g. 4500" /></label>
      <label>or their OTR price (RM)<input name="their_otr" inputMode="decimal" maxLength={12} placeholder="e.g. 118000" /></label>
      <label className="wide">Their freebies<input name="their_freebies" maxLength={160} placeholder="e.g. tint, 1 year insurance, service package" /></label>
      <label>Our current discount (RM) *<input name="our_discount" required inputMode="decimal" maxLength={12} defaultValue={ourDiscount ?? ''} placeholder="e.g. 3000" /></label>
      <label>Customer decides by<input name="decide_by" type="date" /></label>
      <label className="wide">Competitor quotation (photo / PDF, optional)<input name="file" type="file" accept="application/pdf,image/jpeg,image/png" /></label>
      <label className="wide">Note<input name="note" maxLength={500} placeholder="Anything else management should know" /></label>
      <div className="lead-upd-btns">
        <button type="submit" className="btn sm" disabled={busy}>{busy ? 'Sending…' : 'Send SOS'}</button>
        <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
        {msg ? <span className={msg.ok ? 'pct-ok' : 'pct-behind'}>{msg.text}</span> : null}
      </div>
    </form>
  )
}
