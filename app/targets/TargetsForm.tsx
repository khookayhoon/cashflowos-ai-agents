'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { KPIS, MONTHS } from '@/lib/kpi-defs'
import { saveTargets } from './actions'

type T = { month: number; metric: string; target: number }
const keyOf = (metric: string, month: number) => `${metric}:${month}`

export default function TargetsForm({ year, initial }: { year: number; initial: T[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.map(t => [keyOf(t.metric, t.month), String(t.target)])),
  )
  const counts = KPIS.filter(k => k.kind === 'count')
  const scores = KPIS.filter(k => k.kind === 'score')
  const total = (metric: string) => MONTHS.reduce((s, _, i) => s + (Number(vals[keyOf(metric, i + 1)]) || 0), 0)
  const set = (k: string, v: string) => setVals(prev => ({ ...prev, [k]: v.replace(/[^\d.]/g, '') }))

  // Spread a full-year number evenly across 12 months (rounded; remainder goes to the last months).
  const spread = (metric: string) => {
    const v = window.prompt(`Full-year target for ${KPIS.find(k => k.key === metric)?.short}?`)
    const n = Math.round(Number(v))
    if (!v || !Number.isFinite(n) || n < 0) return
    const base = Math.floor(n / 12), extra = n - base * 12
    setVals(prev => {
      const next = { ...prev }
      for (let m = 1; m <= 12; m++) next[keyOf(metric, m)] = String(base + (m > 12 - extra ? 1 : 0))
      return next
    })
  }

  const entries = useMemo(() => {
    const out: { metric: string; month: number; target: number | null }[] = []
    for (const k of counts) for (let m = 1; m <= 12; m++) {
      const raw = vals[keyOf(k.key, m)]
      out.push({ metric: k.key, month: m, target: raw === undefined || raw === '' ? null : Number(raw) })
    }
    for (const k of scores) {
      const raw = vals[keyOf(k.key, 0)]
      out.push({ metric: k.key, month: 0, target: raw === undefined || raw === '' ? null : Number(raw) })
    }
    return out
  }, [vals]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        start(async () => {
          try {
            const r = await saveTargets(year, entries)
            setMsg({ ok: r.ok, text: r.message })
            if (r.ok) router.refresh()
          } catch (err: any) {
            setMsg({ ok: false, text: err?.message || 'Could not save.' })
          }
        })
      }}
    >
      <section className="abox">
        <header className="abox-h"><h2>Monthly targets — {year}</h2></header>
        <div className="abox-b tgt-wrap">
          <table className="tbl tgt-tbl">
            <thead>
              <tr><th>Measure</th>{MONTHS.map(m => <th key={m}>{m}</th>)}<th>Year</th><th /></tr>
            </thead>
            <tbody>
              {counts.map(k => (
                <tr key={k.key}>
                  <td data-label="Measure"><b>{k.short}</b><br /><span className="cap">{k.unit}</span></td>
                  {MONTHS.map((m, i) => (
                    <td key={m} data-label={m}>
                      <input inputMode="numeric" aria-label={`${k.short} ${m}`} value={vals[keyOf(k.key, i + 1)] ?? ''} onChange={e => set(keyOf(k.key, i + 1), e.target.value)} />
                    </td>
                  ))}
                  <td data-label="Year"><b>{total(k.key).toLocaleString('en-MY')}</b></td>
                  <td><button type="button" className="mini" onClick={() => spread(k.key)}>Spread a yearly number</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>Score targets — {year}</h2></header>
        <div className="abox-b">
          <div className="row-actions">
            {scores.map(k => (
              <label key={k.key} className="cap" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <b style={{ color: 'var(--ink)' }}>{k.label}</b>
                <input className="login-input" style={{ width: 140, padding: '8px 10px' }} inputMode="decimal" value={vals[keyOf(k.key, 0)] ?? ''} onChange={e => set(keyOf(k.key, 0), e.target.value)} aria-label={`${k.label} target`} />
              </label>
            ))}
          </div>
        </div>
      </section>

      <div className="row-actions">
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Saving…' : `Save ${year} targets`}</button>
        {msg ? <span className={`pill ${msg.ok ? 'st-active' : 'st-disabled'}`}>{msg.text}</span> : null}
      </div>
    </form>
  )
}
