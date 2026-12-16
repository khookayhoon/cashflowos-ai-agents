'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import MoreSheet, { type MoreTab } from './MoreSheet'
import { canOpen, type Role } from '@/lib/roles'

// 👉 The phone bottom bar (shown ≤768px). Four thumb-size primary tabs + a
//    "More" button that opens the slide-up sheet with everything else, so all
//    10 sections stay reachable on a phone. Keep this in sync with Nav.tsx.
const PRIMARY = [
  { href: '/', label: 'Dashboard', ico: '🏠' },
  { href: '/orders', label: 'Orders', ico: '📋' },
  { href: '/sales', label: 'Sales', ico: '🚗' },
  { href: '/stock', label: 'Stock', ico: '🏷️' },
]

// Everything not on the bottom bar lives in the More sheet.
const MORE: MoreTab[] = [
  // Same order as the desktop menu (Nav.tsx): get sales → after registration → customers → the rest.
  { href: '/activities', label: 'Activities', ico: '📅' },
  { href: '/content', label: 'Content', ico: '📣' },
  { href: '/leads', label: 'Leads', ico: '🧲' },
  { href: '/tss', label: 'TSS', ico: '🔧' },
  { href: '/cash-in', label: 'Disbursement', ico: '🏦' },
  { href: '/ssi-nps', label: 'SSI & NPS', ico: '⭐' },
  { href: '/insurance-renewal', label: 'Insurance Renewal', ico: '🛡️' },
  { href: '/commission', label: 'Commission', ico: '💰' },
  { href: '/customers', label: 'Customers', ico: '🧑‍🤝‍🧑' },
  { href: '/used-car', label: 'Used car', ico: '🚙' },
  { href: '/tasks', label: 'Tasks', ico: '✅' },
  { href: '/approvals', label: 'Approvals', ico: '🙋' },
  { href: '/employees', label: 'AI Employees', ico: '🤖' },
  { href: '/vault', label: 'Vault', ico: '🗄️' },
  { href: '/advisor-kpis', label: 'Advisor KPIs', ico: '📊' },
  { href: '/targets', label: 'Targets', ico: '🎯' },
  { href: '/admin', label: 'Team & Access', ico: '🛡️' },
]

// Only tabs this person's role can open. If some primary tabs are hidden (e.g.
// Staff can't see money), the first allowed More tabs move up to fill the bar.
export default function BottomNav({ role, name }: { role: Role; name: string }) {
  const path = usePathname()
  const [moreOpen, setMoreOpen] = useState(false)
  const allowed = [...PRIMARY, ...MORE].filter(t => canOpen(role, t.href))
  const primary = allowed.slice(0, 4)
  const more = allowed.slice(4)
  const moreActive = more.some(t => t.href === path)
  return (
    <>
      <nav className="bottomnav">
        {primary.map(t => (
          <Link
            key={t.href}
            href={t.href}
            className={path === t.href ? 'active' : ''}
            onClick={() => setMoreOpen(false)}
          >
            <span className="ico" aria-hidden="true">{t.ico}</span>
            {t.label}
          </Link>
        ))}
        <button
          type="button"
          className={`bn-more${moreActive ? ' active' : ''}`}
          onClick={() => setMoreOpen(v => !v)}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
        >
          <span className="ico" aria-hidden="true">⋯</span>
          More
        </button>
      </nav>
      <MoreSheet tabs={more} name={name} open={moreOpen} onClose={() => setMoreOpen(false)} />
    </>
  )
}
