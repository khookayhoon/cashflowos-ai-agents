'use client'

// Orders (SA) › Request stock — enabled once the LoU / cash proof is attached.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { requestStock } from '@/app/stock/actions'

export default function RequestStock({ rcoNo, hasFile, status }: { rcoNo: string; hasFile: boolean; status: string | null }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  if (status === 'requested') return <span className="pill pending">Stock requested</span>
  if (status === 'hiewa') return <span className="pill pending">Requested from Hiewa</span>
  if (!hasFile) return <span className="dt-sub">Attach the LoU / cash proof, then Request</span>
  return (
    <span>
      <button type="button" className="btn sm" disabled={pending} onClick={() => start(async () => {
        const r = await requestStock(rcoNo)
        setMsg({ ok: r.ok, text: r.message })
        if (r.ok) router.refresh()
      })}>{pending ? 'Requesting…' : 'Request stock'}</button>
      {msg ? <span className={`dt-sub ${msg.ok ? 'pct-ok' : 'pct-behind'}`}>{msg.text}</span> : null}
    </span>
  )
}
