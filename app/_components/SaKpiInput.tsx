'use client'

// One cell of the Advisor KPIs grid. Saves on blur / Enter; empty clears it.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setSaKpi } from '@/app/advisor-kpis/actions'

export default function SaKpiInput({ shortName, year, month, metric, label, value }: {
  shortName: string; year: number; month: number; metric: string; label: string; value: number | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const shown = value == null ? '' : String(value)
  const [val, setVal] = useState(shown)
  const [err, setErr] = useState<string | null>(null)

  const save = (next: string) => {
    start(async () => {
      try {
        const r = await setSaKpi({ shortName, year, month, metric, value: next })
        setErr(r.ok ? null : r.message)
        if (r.ok) router.refresh()
        else setVal(shown)
      } catch (e: any) {
        setVal(shown)
        setErr(e?.message || 'Could not save.')
      }
    })
  }

  return (
    <span className="oin">
      <input
        type="text"
        inputMode="decimal"
        placeholder="—"
        aria-label={`${shortName} ${label}`}
        title={err ?? undefined}
        maxLength={7}
        style={{ width: 58, borderColor: err ? 'var(--t-red)' : undefined }}
        value={val}
        disabled={pending}
        onChange={e => setVal(e.target.value.replace(/[^\d.\-]/g, ''))}
        onBlur={e => { if (e.target.value.trim() !== shown) save(e.target.value.trim()) }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
    </span>
  )
}
