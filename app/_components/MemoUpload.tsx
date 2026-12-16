'use client'

// Commission tab › upload a Hiewa memo (Owner / Manager) with what it changes.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function MemoUpload({ applyOptions }: { applyOptions: { value: string; label: string }[] }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const router = useRouter()

  if (!open) {
    return (
      <div className="lead-add-bar">
        <button type="button" className="btn" onClick={() => setOpen(true)}>＋ Upload a memo</button>
        {msg?.ok ? <span className="pct-ok">{msg.text}</span> : null}
      </div>
    )
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      const res = await fetch('/api/memos', { method: 'POST', body: new FormData(e.currentTarget) })
      const j = await res.json().catch(() => ({ ok: false, message: 'Upload failed.' }))
      setMsg({ ok: !!j.ok, text: j.message })
      if (j.ok) { formRef.current?.reset(); setOpen(false); router.refresh() }
    } catch {
      setMsg({ ok: false, text: 'Upload failed — check the connection and try again.' })
    } finally { setBusy(false) }
  }

  return (
    <section className="abox lead-form">
      <header className="abox-h">
        <h2>Upload a Hiewa memo</h2>
        <button type="button" className="abox-x" aria-label="Close" onClick={() => setOpen(false)} style={{ position: 'static' }}>×</button>
      </header>
      <form ref={formRef} onSubmit={submit} className="abox-b lead-grid">
        <label>Memo no.<input name="memo_no" maxLength={40} placeholder="e.g. HAG/2026/045" /></label>
        <label className="wide">Title *<input name="title" required maxLength={120} placeholder="e.g. Year-end Yaris Cross incentive" /></label>
        <label>Valid from *<input name="valid_from" type="date" required /></label>
        <label>Valid to<input name="valid_to" type="date" /></label>
        <label>Applies to
          <select name="applies" defaultValue="ALL">
            {applyOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label>Incentive or deduction
          <select name="kind" defaultValue="incentive">
            <option value="incentive">Incentive (+ RM per car)</option>
            <option value="deduction">Deduction (− RM per car)</option>
          </select>
        </label>
        <label>RM per car *<input name="rm" required inputMode="decimal" maxLength={12} placeholder="e.g. 300" /></label>
        <label className="wide">Memo file (PDF, JPG or PNG, max 8 MB) *<input name="file" type="file" required accept="application/pdf,image/jpeg,image/png" /></label>
        <label className="wide">Note<textarea name="note" maxLength={500} rows={2} placeholder="Anything the SAs should know" /></label>
        <div className="wide lead-actions">
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Save memo'}</button>
          {msg ? <span className={msg.ok ? 'pct-ok' : 'pct-behind'}>{msg.text}</span> : null}
        </div>
      </form>
    </section>
  )
}
