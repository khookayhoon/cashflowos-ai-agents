'use client'

// "Attach LoU / cash proof" → small inline form. Loan: finance company + LoU (PDF/JPG).
// Cash: the RCO's first page showing HIRE PURCHASE: NO. Posts to /api/lou, which re-checks role +
// ownership and renames the file, e.g. "M1 LIM ViosG 1D4 KB" (+ " CASH BUYER" for cash).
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
  const [kind, setKind] = useState<'loan' | 'cash'>('loan')

  if (!open) {
    return (
      <button type="button" className="mini" onClick={() => { setOpen(true); setErr(null) }}>
        📎 {replace ? 'Replace LoU / cash proof' : 'Attach LoU / cash proof'}
      </button>
    )
  }

  const checkFile = (f: File | null | undefined) => {
    if (!f || f.size === 0) return 'Attach the file as a PDF or JPG.'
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
    fd.set('kind', kind)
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
      <label htmlFor={`${uid}-kind`}>Deal</label>
      <select id={`${uid}-kind`} value={kind} onChange={e => setKind(e.target.value as 'loan' | 'cash')}>
        <option value="loan">Loan — attach the LoU</option>
        <option value="cash">Cash — attach RCO page 1 (HIRE PURCHASE: NO)</option>
      </select>
      {kind === 'loan' ? (
        <>
          <label htmlFor={`${uid}-fin`}>Finance</label>
          <input id={`${uid}-fin`} name="finance" list={`${uid}-fins`} required maxLength={40} placeholder="e.g. PBB" autoComplete="off" />
          <datalist id={`${uid}-fins`}>{finances.map(f => <option key={f} value={f} />)}</datalist>
        </>
      ) : null}

      <label htmlFor={`${uid}-file`}>{kind === 'loan' ? 'LoU' : 'RCO page 1'} (PDF or JPG, max 4 MB) — renamed automatically</label>
      <input id={`${uid}-file`} name="file" type="file" accept="application/pdf,image/jpeg,.pdf,.jpg,.jpeg" required onChange={e => setErr(checkFile(e.currentTarget.files?.[0]))} />

      {err ? <p className="proof-err" role="alert">{err}</p> : null}
      <div className="btnrow">
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Attach'}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setOpen(false); setErr(null) }}>Cancel</button>
      </div>
    </form>
  )
}
