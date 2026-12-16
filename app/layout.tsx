import { supabase } from '@/lib/supabase'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import Nav from './_components/Nav'
import BottomNav from './_components/BottomNav'
import ConnStatus from './_components/ConnStatus'
import UserPanel from './_components/UserPanel'
import { getPendingCount } from '@/lib/records'
import { getCurrentUser } from '@/lib/auth'
import { can } from '@/lib/roles'

export const metadata: Metadata = {
  title: 'KKH OS',
  description: 'Your Money Robot — one AI HQ for the whole business.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/logo.svg', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'KKH OS', statusBarStyle: 'default' },
}

// theme-color drives the phone status-bar tint when installed to the home screen.
export const viewport: Viewport = {
  themeColor: '#F5F5F5',
  width: 'device-width',
  initialScale: 1,
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser()

  // Not logged in → only the login / invite screens can render here (proxy.ts
  // sends everything else to /login), so show them without the app chrome.
  if (!user) {
    return (
      <html lang="en">
        <body suppressHydrationWarning>{children}</body>
      </html>
    )
  }

  const pending = can.approve(user.role) ? await getPendingCount() : 0
  // 🆘 SOS cases waiting for Owner / Manager → red badge on Leads.
  const sosWaiting = user.role === 'owner' || user.role === 'manager'
    ? ((await supabase.from('records').select('id', { count: 'exact', head: true }).eq('category', 'sos').neq('status', 'answered')).count ?? 0)
    : 0
  const slipsWaiting = ['owner', 'manager', 'admin'].includes(user.role)
    ? ((await supabase.from('payment_proofs').select('id', { count: 'exact', head: true }).eq('status', 'submitted')).count ?? 0)
    : 0
  const stockReqWaiting = user.role === 'owner' || user.role === 'manager'
    ? ((await supabase.from('records').select('id', { count: 'exact', head: true }).eq('category', 'stock_req').eq('status', 'requested')).count ?? 0)
    : 0
  return (
    <html lang="en">
      <body suppressHydrationWarning>
        <div className="app">
          {/* Desktop sidebar — hidden on phones (BottomNav takes over ≤768px). */}
          <aside className="side">
            <div className="brand"><img className="logo" src="/icons/logo.svg" alt="" aria-hidden="true" /> KKH OS</div>
            <UserPanel name={user.name} email={user.email} role={user.role} />
            <Nav role={user.role} pendingCount={pending} badges={{ '/leads': sosWaiting, '/stock': stockReqWaiting, '/cash-in': slipsWaiting }} />
          </aside>
          <main className="main"><ConnStatus />{children}</main>
        </div>
        {/* Phone bottom bar — hidden on desktop. */}
        <BottomNav role={user.role} name={user.name || user.email} />
      </body>
    </html>
  )
}
