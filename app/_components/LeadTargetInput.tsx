'use client'

// Targets page: one advisor's lead target for a month. Saves on blur / Enter.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setLeadTarget } from '@/app/leads/actions'

export default function LeadTargetInput({ shortName, year, month, value }: {
  shortName: string; year: number; month: number; value: number | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const shown = value == null ? '' : String(value)
  const [val, setVal] = useState(shown)
  const [err, setErr] = useState<string | null>(null)

  const save = (next: string) => {
    start(async () => {
      try {
        const r = await setLeadTarget({ shortName, year, month, target: next })
        setErr(r.ok ? null : r.message)
        if (r.ok) router.refresh()
        else setVal(shown)
      } catch (e: any) {
        setVal(shown)
        setErr(e?.message || 'Could not save — refresh and try again.')
      }
    })
  }

  return (
    <span className="oin">
      <input
        type="text"
        inputMode="numeric"
        placeholder="—"
        aria-label={`${shortName} lead target`}
        maxLength={3}
        style={{ width: 64 }}
        value={val}
        disabled={pending}
        onChange={e => setVal(e.target.value.replace(/\D/g, ''))}
        onBlur={e => { if (e.target.value.trim() !== shown) save(e.target.value.trim()) }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      {err ? <span className="pct-behind" style={{ marginLeft: 6, fontSize: 12 }}>{err}</span> : null}
    </span>
  )
}
