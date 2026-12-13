'use client'

// Stock tab › new-month reminder: Owner/Manager start the new month's list once all stock is updated.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { startStockMonth } from '@/app/stock/actions'

export default function StockRolloverButton({ label }: { label: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <span className="stag">
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => {
          if (!confirm(`Start the ${label} list now?\n\nOnly do this after the latest Toyota exports and your FDP N sheet are in Drive and synced, and every car from last month is accounted for.`)) return
          start(async () => {
            try {
              const r = await startStockMonth()
              setMsg(r.message)
              if (r.ok) router.refresh()
            } catch (e: any) { setMsg(e?.message || 'Something went wrong — refresh and try again.') }
          })
        }}
      >{pending ? 'Starting…' : `Start ${label} list`}</button>
      {msg ? <span className="dt-sub">{msg}</span> : null}
    </span>
  )
}
