'use client'

// "Attach LoU" → small inline form: finance company + PDF/JPG. Posts to /api/lou
// (which re-checks role + ownership on the server).
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'

const MAX_BYTES = 4 * 1024 * 1024
const OK_EXT = /\.(pdf|jpe?g)$/i
const OK_MIME = ['application/pdf', 'image/jpeg']

export default function LouUpload({ rcoNo, finances, replace = false }: { rcoNo: string; finances: string[]; replace?: boolean }) {
  const router = useRouter()
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (!open) {
    return (
      <button type="button" className="mini" onClick={() => { setOpen(true); setErr(null) }}>
        📎 {replace ? 'Replace LoU' : 'Attach LoU'}
      </button>
    )
  }

  const checkFile = (f: File | null | undefined) => {
    if (!f || f.size === 0) return 'Attach the LoU as a PDF or JPG.'
    if (f.size > MAX_BYTES) return `That file is ${(f.size / 1024 / 1024).toFixed(1)} MB — the limit is 4 MB.`
    if (!OK_MIME.includes(f.type) && !OK_EXT.test(f.name)) return 'The LoU must be a PDF or JPG file.'
    return null
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const problem = checkFile(fd.get('file') as File | null)
    if (problem) { setErr(problem); return }
    fd.set('rco_no', rcoNo)
    setBusy(true)
    setErr(null)
    try {
      const res = await fetch('/api/lou', { method: 'POST', body: fd })
      const r = ((await res.json().catch(() => null)) as { ok: boolean; message: string } | null) ?? { ok: false, message: 'Upload failed — please try again.' }
      if (r.ok) { setOpen(false); router.refresh() } else setErr(r.message)
    } catch {
      setErr('Upload failed — check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="proof-form" onSubmit={submit} aria-label={`Attach LoU for RCO ${rcoNo}`}>
      <label htmlFor={`${uid}-fin`}>Finance</label>
      <input id={`${uid}-fin`} name="finance" list={`${uid}-fins`} required maxLength={40} placeholder="e.g. PBB" autoComplete="off" />
      <datalist id={`${uid}-fins`}>{finances.map(f => <option key={f} value={f} />)}</datalist>

      <label htmlFor={`${uid}-file`}>LoU (PDF or JPG, max 4 MB)</label>
      <input id={`${uid}-file`} name="file" type="file" accept="application/pdf,image/jpeg,.pdf,.jpg,.jpeg" required onChange={e => setErr(checkFile(e.currentTarget.files?.[0]))} />

      {err ? <p className="proof-err" role="alert">{err}</p> : null}
      <div className="btnrow">
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Attach'}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setOpen(false); setErr(null) }}>Cancel</button>
      </div>
    </form>
  )
}
