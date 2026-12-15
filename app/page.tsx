import { getRecords, rm } from '@/lib/records'
import { supabase, supabaseConfigured } from '@/lib/supabase'
import FunnelBar from '@/app/_components/FunnelBar'
import Stat from '@/app/_components/Stat'
import { getCurrentUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { getCarFunnel } from '@/lib/dealer/funnel'
import { getScorecard } from '@/lib/kpi'
import KpiScorecard from '@/app/_components/KpiScorecard'
import ModelBoard from '@/app/_components/ModelBoard'
import { modelBreakdown, unknownModelCodes } from '@/lib/models'
import { saCommitments } from '@/lib/sa'
import SaCommitments from '@/app/_components/SaCommitments'
import AdvisorDashboard from '@/app/_components/AdvisorDashboard'
import ViewAsAdvisor from '@/app/_components/ViewAsAdvisor'
import { getAdvisors } from '@/lib/advisors'
import { getTssSummary } from '@/lib/tss'

export const dynamic = 'force-dynamic'

// Count of proposals still waiting on a human YES — the 🙋 number. Guarded so an
// unconfigured/placeholder Supabase returns 0 instantly instead of hanging.
async function proposedCount(): Promise<number> {
  if (!supabaseConfigured) return 0
  const { count, error } = await supabase
    .from('agent_actions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'proposed')
  if (error) return 0
  return count ?? 0
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const user = await getCurrentUser()
  const { as: asAdvisor } = await searchParams
  const role = user?.role ?? 'advisor'
  const showMoney = can.seeMoney(role)       // Advisors: funnel only, no money totals
  const canApprove = can.approve(role)      // only roles that can approve get the link
  const ownOnly = !can.seeAllDealerData(role) // Advisors: their own pipeline
  const notLinked = ownOnly && !user?.advisor_name
  const showKpi = role === 'owner' || role === 'manager' || role === 'executive' // management scorecard

  // Advisors get their own dashboard (scorecard, to-do, follow-ups, leaderboard).
  if (role === 'advisor' && user && !notLinked) return <AdvisorDashboard user={user} />

  // Owner / Manager: "View as advisor" (?as=ShortName) — read-only preview of that advisor's dashboard.
  const advisors = role === 'owner' || role === 'manager' ? await getAdvisors() : null
  if (advisors && user && asAdvisor) {
    const full = advisors.fullOf(asAdvisor)
    if (full) {
      return <AdvisorDashboard user={{ ...user, role: 'advisor', advisor_name: full, name: asAdvisor }} previewOf={asAdvisor} />
    }
  }
  const viewAsList = advisors?.list.filter(a => a.active && a.full_name && a.short_name.toUpperCase() !== 'OFFICE' && !/house/i.test(a.role ?? '')).map(a => a.short_name) ?? []

  const showSa = showKpi || (ownOnly && !notLinked) // management: everyone; advisor: own row
  const [rows, waiting, funnel, kpi, models, unknownCodes, sa, tss] = await Promise.all([
    showMoney ? getRecords() : Promise.resolve([]),
    showMoney ? proposedCount() : Promise.resolve(0),
    notLinked ? Promise.resolve(null) : getCarFunnel(ownOnly ? user?.advisor_name : null),
    showKpi ? getScorecard() : Promise.resolve(null),
    showKpi ? modelBreakdown(null) : Promise.resolve(null),
    showKpi ? unknownModelCodes() : Promise.resolve([]),
    showSa ? saCommitments(ownOnly ? user?.advisor_name : null) : Promise.resolve(null),
    showKpi ? getTssSummary().catch(e => { console.error('[KKH] tss:', e); return null }) : Promise.resolve(null),
  ])

  // ── The Money row ───────────────────────────────────────────────
  const sum = (cat: string, statuses?: string[]) =>
    rows
      .filter(r => r.category === cat && (!statuses || statuses.includes((r.status || '').toLowerCase())))
      .reduce((s, r) => s + Number(r.amount || 0), 0)

  const cashIn = sum('cash_in', ['paid'])
  const cashOut = sum('cash_out')
  const net = cashIn - cashOut
  // "Who owes me" = money-in that hasn't landed yet (incl. bank disbursements awaiting Admin's check).
  const owed = sum('cash_in', ['waiting', 'overdue', 'unpaid', 'pending'])

  return (
    <>
      <h1 className="ph">Dashboard</h1>
      {viewAsList.length ? <ViewAsAdvisor advisors={viewAsList} /> : null}
      <p className="cap">{showMoney ? 'Your car sales pipeline, the money, and what needs your YES.' : 'Your pipeline at a glance.'}</p>

      {/* Row 1 — the car-sales funnel */}
      {notLinked ? (
        <div className="banner info">Your account isn&apos;t linked to an advisor name yet, so there&apos;s no pipeline to show. Ask the Owner or Manager to link it in Team &amp; Access.</div>
      ) : funnel ? (
        <FunnelBar title={ownOnly ? 'Your car sales pipeline' : 'Car sales pipeline'} stages={funnel.stages} />
      ) : null}

      {/* Order (owner's choice): ① KPI scorecard → ② By model → ③ Advisor commitments */}
      {/* ① KPI scorecard — management only */}
      {kpi ? <KpiScorecard cards={kpi.cards} month={kpi.month} canEdit={role === 'owner' || role === 'manager'} tss={tss} sales={kpi.sales} /> : null}

      {/* ② Model breakdown — management only */}
      {models ? (
        <div className="tss-page">
          <p className="rowlabel">By model — {new Date().getFullYear()} plan (OAP / RAP)</p>
          {unknownCodes.length ? (
            <div className="banner warn">
              ⚠️ {unknownCodes.length} model code{unknownCodes.length > 1 ? 's are' : ' is'} not in the Master Reference sheet and counted as <b>Unknown</b>:{' '}
              {unknownCodes.slice(0, 6).map(u => `${u.code} (${u.n})`).join(', ')}{unknownCodes.length > 6 ? '…' : ''}. Add {unknownCodes.length > 1 ? 'them' : 'it'} to the Models tab.
            </div>
          ) : null}
          <ModelBoard rows={models} tss={tss?.byGroup ?? null} tssTarget={tss?.target ?? 15} />
        </div>
      ) : null}

      {/* ③ Advisor commitments — management sees all, an advisor sees their own */}
      {sa && sa.rows.length ? <SaCommitments rows={sa.rows} month={sa.month} own={ownOnly} /> : null}

      {/* Row 2 — the money + the 🙋 count (hidden from Advisors) */}
      {showMoney ? (<>
      <p className="rowlabel">The Money</p>
      <div className="grid">
        <Stat label="Cash In (received)" value={rm(cashIn)} />
        <Stat label="Cash Out" value={rm(cashOut)} />
        <Stat label="Net" value={rm(net)} />
        <Stat label="Who Owes Me" value={rm(owed)} href="/cash-in" />
        <Stat label="🙋 Needs your YES" value={waiting} yes={waiting > 0} href={canApprove ? '/approvals' : undefined} />
      </div>
      </>) : null}
    </>
  )
}
