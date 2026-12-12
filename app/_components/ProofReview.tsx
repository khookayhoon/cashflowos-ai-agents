'use client'

// Verify / Reject buttons for one payment proof (Sales tab → "Payment proofs to check").
// Calls the 'use server' actions in app/proofs/actions.ts (they re-check the role).
import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { verifyProof, rejectProof, type ProofResult } from '@/app/proofs/actions'
import { PROOF_LABEL } from '@/lib/dealer/types'
import type { ProofRow } from '@/lib/dealer/data'

const PROOF_PILL = { submitted: 'pending', verified: 'paid', rejected: 'rejected' } as const

// The proofs already uploaded for a car / booking, as small pills that open the file.
export function ProofLinks({ proofs }: { proofs: ProofRow[] }) {
  if (proofs.length === 0) return <span className="muted">No proofs</span>
  return (
    <span className="proof-list">
      {proofs.map(p => (
        <a
          key={p.id}
          href={`/proofs/view/${p.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`pill ${PROOF_PILL[p.status]}`}
          title={p.status === 'rejected' && p.reject_reason ? `Rejected: ${p.reject_reason}` : `${PROOF_LABEL[p.kind]} — ${p.status}`}
        >
          {PROOF_LABEL[p.kind] ?? p.kind} · {p.status === 'verified' ? '✓' : p.status === 'rejected' ? '✗ rejected' : 'to check'}
        </a>
      ))}
    </span>
  )
}

export default function ProofReview({ id }: { id: number }) {
  const router = useRouter()
  const uid = useId()
  const [pending, start] = useTransition()
  const [done, setDone] = useState<ProofResult | null>(null)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  if (done?.ok) return <p className="decided">{done.message}</p>

  const run = (fn: () => Promise<ProofResult>) =>
    start(async () => {
      try {
        const r = await fn()
        setDone(r)
        if (r.ok) router.refresh()
      } catch (e: any) {
        setDone({ ok: false, message: e?.message || 'Something went wrong — refresh and try again.' })
      }
    })

  return (
    <div className="proof-review">
      {rejecting ? (
        <form
          className="proof-reject"
          onSubmit={e => { e.preventDefault(); run(() => rejectProof(id, reason)) }}
        >
          <label htmlFor={`${uid}-why`}>Reason for rejecting</label>
          <input
            id={`${uid}-why`}
            type="text"
            value={reason}
            maxLength={300}
            required
            autoFocus
            placeholder="e.g. amount doesn’t match, photo unclear"
            onChange={e => setReason(e.target.value)}
          />
          <div className="btnrow">
            <button type="submit" className="mini danger" disabled={pending || !reason.trim()}>{pending ? '…' : 'Reject'}</button>
            <button type="button" className="mini" disabled={pending} onClick={() => setRejecting(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="btnrow">
          <button type="button" className="mini" disabled={pending} onClick={() => run(() => verifyProof(id))}>
            {pending ? '…' : '✅ Verify'}
          </button>
          <button type="button" className="mini danger" disabled={pending} onClick={() => setRejecting(true)}>
            ❌ Reject
          </button>
        </div>
      )}
      {done && !done.ok ? <p className="proof-err" role="alert">{done.message}</p> : null}
    </div>
  )
}
