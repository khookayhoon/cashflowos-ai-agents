import { supabase } from '@/lib/supabase'
import { requireUser } from '@/lib/auth'
import AdminClient, { type TeamRow, type ActivityRow } from './AdminClient'
import SyncPanel from './SyncPanel'
import { driveConfigured, robotEmail } from '@/lib/dealer/drive'
import { lastSyncRun } from '@/lib/dealer/sync'

// Distinct advisor names found in the dealer reports (for the link dropdown).
async function advisorNames(): Promise<string[]> {
  const [s, o] = await Promise.all([
    supabase.from('dealer_sales').select('advisor_name').not('advisor_name', 'is', null).limit(5000),
    supabase.from('dealer_orders').select('advisor_name').not('advisor_name', 'is', null).limit(5000),
  ])
  const byUpper = new Map<string, string>()
  for (const r of [...(o.data ?? []), ...(s.data ?? [])]) {
    const n = String(r.advisor_name).trim()
    if (n && n.toUpperCase() !== 'OFFICE' && !byUpper.has(n.toUpperCase())) byUpper.set(n.toUpperCase(), n)
  }
  return [...byUpper.values()].sort((a, b) => a.localeCompare(b))
}

export const dynamic = 'force-dynamic'

// Team & Access — Owner + Manager (proxy.ts blocks everyone else; requireUser re-checks).
// AdminLTE-style: four colored info boxes, then the team table and activity log.
export default async function AdminPage() {
  const me = await requireUser(['owner', 'manager'])

  const [{ data: users }, { data: activity }, advisors, lastRun] = await Promise.all([
    supabase
      .from('app_users')
      .select('id,email,name,display_name,role,status,created_at,last_login_at,advisor_name')
      .order('created_at', { ascending: true }),
    supabase
      .from('app_activity')
      .select('id,at,user_email,action,detail')
      .order('at', { ascending: false })
      .limit(60),
    advisorNames(),
    lastSyncRun(),
  ])

  const team = (users ?? []) as TeamRow[]
  const dayAgo = Date.now() - 86400_000
  const stats = {
    total: team.filter(u => u.status !== 'disabled').length,
    activeToday: team.filter(u => u.status !== 'disabled' && u.last_login_at && new Date(u.last_login_at).getTime() > dayAgo).length,
    pending: team.filter(u => u.status === 'invited').length,
    disabled: team.filter(u => u.status === 'disabled').length,
  }

  return (
    <>
      <h1 className="ph">Team &amp; Access <small className="ph-sub">Admin</small></h1>
      <p className="cap">Invite your team, choose what each person can see, and lock anyone out instantly.</p>

      <div className="ibox-grid">
        <InfoBox color="aqua" label="Team members" value={stats.total} icon="users" />
        <InfoBox color="green" label="Active today" value={stats.activeToday} icon="check" />
        <InfoBox color="yellow" label="Pending invites" value={stats.pending} icon="mail" />
        <InfoBox color="red" label="Disabled" value={stats.disabled} icon="ban" />
      </div>

      <SyncPanel driveReady={driveConfigured()} robot={robotEmail()} lastRun={lastRun} />

      <AdminClient meId={me.id} meRole={me.role} team={team} advisors={advisors} activity={(activity ?? []) as ActivityRow[]} />
    </>
  )
}

const ICONS: Record<string, React.ReactNode> = {
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
      <circle cx="17" cy="9" r="2.5" /><path d="M16 14.2c2.6.1 4.4 1.7 5 4.8" />
    </>
  ),
  check: (<><circle cx="12" cy="12" r="8.5" /><path d="M8 12.3l2.7 2.7L16.2 9.4" /></>),
  mail: (<><rect x="3.5" y="6" width="17" height="12" rx="1.5" /><path d="M4 7l8 6 8-6" /></>),
  ban: (<><circle cx="12" cy="12" r="8.5" /><path d="M6 6l12 12" /></>),
}

function InfoBox({ color, label, value, icon }: { color: string; label: string; value: number; icon: string }) {
  return (
    <div className="ibox">
      <span className={`ibox-icon ${color}`} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {ICONS[icon]}
        </svg>
      </span>
      <div className="ibox-content">
        <span className="ibox-text">{label}</span>
        <span className="ibox-number">{value}</span>
      </div>
    </div>
  )
}
