'use client'

// Orders tab › quick filters above the bookings list: Model · Model Code · SA.
// Each choice is kept in the page URL (?model=&code=&sa=) so a refresh / share keeps it.
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

export type FilterOption = { value: string; label: string; count: number }

export default function OrderFilters({ models, codes, sas }: { models: FilterOption[]; codes: FilterOption[]; sas: FilterOption[] }) {
  const router = useRouter()
  const path = usePathname()
  const params = useSearchParams()

  const set = (key: 'model' | 'code' | 'sa', value: string) => {
    const sp = new URLSearchParams(params.toString())
    if (value) sp.set(key, value)
    else sp.delete(key)
    if (key === 'model') sp.delete('code') // model codes belong to a model
    const qs = sp.toString()
    router.push(qs ? `${path}?${qs}` : path, { scroll: false })
  }
  const any = ['model', 'code', 'sa'].some(k => params.get(k))

  const pick = (key: 'model' | 'code' | 'sa', label: string, opts: FilterOption[]) => (
    <label className="ofl">
      <span>{label}</span>
      <select value={params.get(key) ?? ''} onChange={e => set(key, e.target.value)}>
        <option value="">All</option>
        {opts.map(o => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
      </select>
    </label>
  )

  return (
    <div className="ofilters" role="group" aria-label="Filter bookings">
      {pick('model', 'Model', models)}
      {pick('code', 'Model Code', codes)}
      {pick('sa', 'SA', sas)}
      {any ? <button type="button" className="btn sm ghost" onClick={() => router.push(path, { scroll: false })}>Clear</button> : null}
    </div>
  )
}
