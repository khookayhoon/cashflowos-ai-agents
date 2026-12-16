'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { canOpen, type Role } from '@/lib/roles'

// 👉 The desktop sidebar tabs, grouped under micro-cap section labels.
//    Adding a tab? Add ONE line to the right group here, add the SAME tab to
//    BottomNav.tsx (bottom bar or the More sheet, so it shows on phones too),
//    and create app/<name>/page.tsx.
//    See docs/add-a-tab-prompt.md for the copy-paste prompt that does all three.
export const NAV_GROUPS: { label: string; tabs: { href: string; label: string }[] }[] = [
  { label: 'Overview', tabs: [
    { href: '/', label: 'Dashboard' },
  ] },
  // Follows the owner's process: activities → leads → orders + stock → sales (registration),
  // then the after-registration work, then looking after customers.
  { label: 'Get sales', tabs: [
    { href: '/activities', label: 'Activities' },
    { href: '/content', label: 'Content' },
    { href: '/leads', label: 'Leads' },
    { href: '/orders', label: 'Orders' },
    { href: '/stock', label: 'Stock' },
    { href: '/sales', label: 'Sales' },
  ] },
  { label: 'After registration', tabs: [
    { href: '/tss', label: 'TSS' },
    { href: '/cash-in', label: 'Disbursement' },
    { href: '/ssi-nps', label: 'SSI & NPS' },
    { href: '/insurance-renewal', label: 'Insurance Renewal' },
    { href: '/commission', label: 'Commission' },
  ] },
  { label: 'Customers', tabs: [
    { href: '/customers', label: 'Customers' },
    { href: '/used-car', label: 'Used car' },
  ] },
  { label: 'Work', tabs: [
    { href: '/tasks', label: 'Tasks' },
  ] },
  { label: 'Robot', tabs: [
    { href: '/approvals', label: 'Approvals' },
    { href: '/employees', label: 'AI Employees' },
    { href: '/vault', label: 'Vault' },
  ] },
  { label: 'Admin', tabs: [
    { href: '/advisor-kpis', label: 'Advisor KPIs' },
    { href: '/targets', label: 'Targets & Reference' },
    { href: '/admin', label: 'Team & Access' },
  ] },
]

// Flat list kept for anything that wants every tab in one array.
export const TABS = NAV_GROUPS.flatMap(g => g.tabs)

// `pendingCount` is an optional seam: pass it (from a server component that
// already knows the number) to show the clay 🙋 badge on Approvals. We never
// fetch here — a client nav must stay free of its own server round-trips.
// Only tabs this person's role can open are shown (see lib/roles.ts).
export default function Nav({ role, pendingCount, badges }: { role: Role; pendingCount?: number; badges?: Record<string, number> }) {
  const path = usePathname()
  const groups = NAV_GROUPS
    .map(g => ({ ...g, tabs: g.tabs.filter(t => canOpen(role, t.href)) }))
    .filter(g => g.tabs.length > 0)
  return (
    <nav className="nav">
      {groups.map(group => (
        <div className="nav-group" key={group.label}>
          <p className="nav-label">{group.label}</p>
          {group.tabs.map(t => (
            <Link key={t.href} href={t.href} className={path === t.href ? 'active' : ''}>
              <span>{t.label}</span>
              {t.href === '/approvals' && pendingCount ? (
                <span className="nav-badge" aria-label={`${pendingCount} pending`}>{pendingCount}</span>
              ) : null}
              {badges?.[t.href] ? <span className="nav-badge" aria-label={`${badges[t.href]} waiting`} title="SOS cases waiting">{badges[t.href]}</span> : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  )
}
