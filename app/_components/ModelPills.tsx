import Link from 'next/link'
import { ALL_GROUPS, type ModelGroup } from '@/lib/model-defs'

// Filter bar: All · Vios · Cross · Yaris Cross · Hilux · Veloz · Yaris · Others (+ Unknown if any).
// Keeps the page's other search params (e.g. month, q, type) when switching model.
export default function ModelPills({
  path, counts, active, params = {},
}: { path: string; counts: Record<ModelGroup, number>; active: ModelGroup | null; params?: Record<string, string | undefined> }) {
  const href = (model: ModelGroup | null) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v && k !== 'model') sp.set(k, v)
    if (model) sp.set('model', model)
    const qs = sp.toString()
    return qs ? `${path}?${qs}` : path
  }
  const total = ALL_GROUPS.reduce((s, g) => s + (counts[g] ?? 0), 0)
  const shown = ALL_GROUPS.filter(g => g !== 'Unknown' || (counts[g] ?? 0) > 0)
  return (
    <nav className="model-pills" aria-label="Filter by model">
      <Link href={href(null)} className={`model-pill${active ? '' : ' on'}`}>All <b>{total}</b></Link>
      {shown.map(g => (
        <Link key={g} href={href(g)} className={`model-pill${active === g ? ' on' : ''}`}>{g} <b>{counts[g] ?? 0}</b></Link>
      ))}
    </nav>
  )
}

export const emptyCounts = (): Record<ModelGroup, number> => Object.fromEntries(ALL_GROUPS.map(g => [g, 0])) as Record<ModelGroup, number>
