'use client'

// "Upload proof" button → small inline form (kind, amount, date, file, note).
// Posts to /api/proofs (which re-checks the role + ownership on the server).
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PROOF_KINDS, PROOF_LABEL, type ProofKind } from '@/lib/dealer/types'

const MAX_BYTES = 4 * 1024 * 1024
const OK_EXT = /\.(jpe?g|png|webp|heic|heif|pdf)$/i
const OK_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']

const todayKL = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())

export default function ProofUpload({
  chassisNo,
  rcoNo,
  defaultKind = 'bank_disbursement',
  carLabel,
}: {
  chassisNo?: string | null
  rcoNo?: string | null
  defaultKind?: ProofKind
  carLabel?: string
}) {
  const router = useRouter()
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)

  // Bank disbursement needs an invoiced car (chassis) — hide it on bookings without one.
  const kinds = PROOF_KINDS.filter(k => k !== 'bank_disbursement' || !!chassisNo)

  if (!open) {
    return (
      <div className="proof-up">
        <button type="button" className="mini" onClick={() => { setOpen(true); setResult(null) }}>
          📎 Upload proof
        </button>
        {result?.ok ? <p className="proof-msg" role="status">{result.message}</p> : null}
      </div>
    )
  }

  const checkFile = (f: File | undefined | null): string | null => {
    if (!f || f.size === 0) return 'Attach a photo or PDF of the payment.'
    if (f.size > MAX_BYTES) return `That file is ${(f.size / 1024 / 1024).toFixed(1)} MB — the limit is 4 MB. Take a smaller photo or compress the PDF.`
    if (!OK_MIME.includes(f.type) && !OK_EXT.test(f.name)) return 'Only photos (JPG, PNG, WEBP, HEIC) or PDF files.'
    return null
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const problem = checkFile(fd.get('file') as File | null)
    if (problem) { setFileError(problem); return }
    if (chassisNo) fd.set('chassis_no', chassisNo)
    if (rcoNo) fd.set('rco_no', rcoNo)
    setBusy(true)
    setResult(null)
    try {
      const res = await fetch('/api/proofs', { method: 'POST', body: fd })
      const json = (await res.json().catch(() => null)) as { ok: boolean; message: string } | null
      const r = json ?? { ok: false, message: res.status === 413 ? 'That file is too big (max 4 MB).' : 'Upload failed — please try again.' }
      setResult(r)
      if (r.ok) {
        setOpen(false)
        router.refresh()
      }
    } catch {
      setResult({ ok: false, message: 'Upload failed — check your connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="proof-form" onSubmit={submit} aria-label={`Upload payment proof${carLabel ? ' for ' + carLabel : ''}`}>
      {carLabel ? <p className="proof-for">{carLabel}</p> : null}
      <label htmlFor={`${uid}-kind`}>Payment for</label>
      <select id={`${uid}-kind`} name="kind" defaultValue={kinds.includes(defaultKind) ? defaultKind : kinds[0]} required>
        {kinds.map(k => <option key={k} value={k}>{PROOF_LABEL[k]}</option>)}
      </select>

      <label htmlFor={`${uid}-amt`}>Amount (RM)</label>
      <input id={`${uid}-amt`} name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required placeholder="e.g. 5000" />

      <label htmlFor={`${uid}-date`}>Date received</label>
      <input id={`${uid}-date`} name="received_date" type="date" defaultValue={todayKL()} max={todayKL()} required />

      <label htmlFor={`${uid}-file`}>Photo or PDF (max 4 MB)</label>
      <input
        id={`${uid}-file`}
        name="file"
        type="file"
        accept="image/*,application/pdf"
        required
        aria-describedby={fileError ? `${uid}-ferr` : undefined}
        onChange={e => setFileError(checkFile(e.currentTarget.files?.[0]))}
      />
      {fileError ? <p id={`${uid}-ferr`} className="proof-err" role="alert">{fileError}</p> : null}

      <label htmlFor={`${uid}-note`}>Note (optional)</label>
      <input id={`${uid}-note`} name="note" type="text" maxLength={500} placeholder="e.g. bank ref no." />

      {result && !result.ok ? <p className="proof-err" role="alert">{result.message}</p> : null}

      <div className="btnrow">
        <button type="submit" className="btn" disabled={busy || !!fileError}>{busy ? 'Uploading…' : 'Send proof'}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { setOpen(false); setFileError(null); setResult(null) }}>Cancel</button>
      </div>
    </form>
  )
}
