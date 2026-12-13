import Link from 'next/link'
import { MODEL_GROUPS, type ModelGroup } from '@/lib/model-defs'

// Filter bar: All · Vios · Yaris · Cross · Hilux · Veloz · Others, each with its count.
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
  const total = MODEL_GROUPS.reduce((s, g) => s + (counts[g] ?? 0), 0)
  return (
    <nav className="model-pills" aria-label="Filter by model">
      <Link href={href(null)} className={`model-pill${active ? '' : ' on'}`}>All <b>{total}</b></Link>
      {MODEL_GROUPS.map(g => (
        <Link key={g} href={href(g)} className={`model-pill${active === g ? ' on' : ''}`}>{g} <b>{counts[g] ?? 0}</b></Link>
      ))}
    </nav>
  )
}

export const emptyCounts = (): Record<ModelGroup, number> => Object.fromEntries(MODEL_GROUPS.map(g => [g, 0])) as Record<ModelGroup, number>
