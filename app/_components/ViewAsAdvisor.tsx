'use client'

// Owner / Manager: pick an advisor to see their dashboard exactly as they do.
import { useRouter } from 'next/navigation'

export default function ViewAsAdvisor({ advisors }: { advisors: string[] }) {
  const router = useRouter()
  return (
    <p className="cap" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span>View as advisor:</span>
      <select
        defaultValue=""
        aria-label="View the dashboard as an advisor"
        onChange={e => { if (e.target.value) router.push(`/?as=${encodeURIComponent(e.target.value)}`) }}
        style={{ font: 'inherit', padding: '4px 8px' }}
      >
        <option value="">Choose…</option>
        {advisors.map(a => <option key={a} value={a}>{a}</option>)}
      </select>
    </p>
  )
}
