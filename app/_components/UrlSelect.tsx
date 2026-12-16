'use client'

// A dropdown that sets one ?param in the page URL (keeps the other filters), e.g. the SA filter on Leads.
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

export default function UrlSelect({ param, label, allLabel, options }: { param: string; label: string; allLabel: string; options: { value: string; label: string }[] }) {
  const router = useRouter()
  const path = usePathname()
  const params = useSearchParams()
  return (
    <label className="ofl">
      <span>{label}</span>
      <select value={params.get(param) ?? ''} onChange={e => {
        const sp = new URLSearchParams(params.toString())
        if (e.target.value) sp.set(param, e.target.value); else sp.delete(param)
        const qs = sp.toString()
        router.push(qs ? `${path}?${qs}` : path, { scroll: false })
      }}>
        <option value="">{allLabel}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
