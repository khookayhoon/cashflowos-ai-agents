import Link from 'next/link'
import UpdateButton from '@/app/_components/UpdateButton'
import { lastSyncRun } from '@/lib/dealer/sync'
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
import { modelBreakdown, unknownModelCodes, modelSupply } from '@/lib/models'
import { saCommitments } from '@/lib/sa'
import SaCommitments from '@/app/_components/SaCommitments'
import CommitBoard from '@/app/_components/CommitBoard'
import { getSsiByAdvisor, SSI_TARGET, NPS_TARGET } from '@/lib/ssi'
import AdvisorDashboard from '@/app/_components/AdvisorDashboard'
import ViewAsAdvisor from '@/app/_components/ViewAsAdvisor'
import { getAdvisors } from '@/lib/advisors'
import { getTssSummary } from '@/lib/tss'
import { getDashProcess } from '@/lib/dashboard-process'
import { getCommission } from '@/lib/commission'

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
  // Last Drive update (Dashboard "Update" button / Sync now), Malaysia time.
  const lastRun = role === 'owner' || role === 'manager' ? await lastSyncRun().catch(() => null) : null
  const lastUpdate = lastRun?.started_at ? new Date(lastRun.started_at).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : null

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
  // This month's per-model targets from the Targets & Commitments sheet (model tab).
  const nowMY = new Date(Date.now() + 8 * 3600_000)
  const modelTargets = showKpi && supabaseConfigured
    ? Object.fromEntries(((await supabase.from('model_targets').select('model_group,sales_target,order_target').eq('year', nowMY.getUTCFullYear()).eq('month', nowMY.getUTCMonth() + 1)).data ?? [])
        .map((r: any) => [r.model_group, { sales: r.sales_target == null ? null : Number(r.sales_target), orders: r.order_target == null ? null : Number(r.order_target) }]))
    : null
  const [dash, comm] = showKpi && user
    ? await Promise.all([
        getDashProcess(user).catch(e => { console.error('[KKH] dash process:', e); return null }),
        getCommission().catch(e => { console.error('[KKH] commission:', e); return null }),
      ])
    : [null, null]
  const [waiting, funnel, kpi, models, unknownCodes, sa, tss, supply, ssiBySa] = await Promise.all([
    showMoney ? proposedCount() : Promise.resolve(0),
    // The car-sales pipeline was taken off the management dashboard (Owner, 15 Dec 2026).
    notLinked || showKpi ? Promise.resolve(null) : getCarFunnel(ownOnly ? user?.advisor_name : null),
    showKpi ? getScorecard() : Promise.resolve(null),
    showKpi ? modelBreakdown(null) : Promise.resolve(null),
    showKpi ? unknownModelCodes() : Promise.resolve([]),
    showSa ? saCommitments(ownOnly ? user?.advisor_name : null) : Promise.resolve(null),
    showKpi ? getTssSummary().catch(e => { console.error('[KKH] tss:', e); return null }) : Promise.resolve(null),
    showKpi ? modelSupply().catch(e => { console.error('[KKH] supply:', e); return null }) : Promise.resolve(null),
    showKpi ? getSsiByAdvisor().catch(e => { console.error('[KKH] ssi by SA:', e); return null }) : Promise.resolve(null),
  ])

  return (
    <>
      <h1 className="ph">Dashboard</h1>
      {role === 'owner' || role === 'manager' ? <UpdateButton last={lastUpdate} /> : null}
      {viewAsList.length ? <ViewAsAdvisor advisors={viewAsList} /> : null}
      <p className="cap">{showKpi ? 'KPIs, models, advisors, the money and what needs your YES.' : showMoney ? 'Your car sales pipeline, the money, and what needs your YES.' : 'Your pipeline at a glance.'}</p>

      {/* Row 1 — the car-sales funnel */}
      {notLinked ? (
        <div className="banner info">Your account isn&apos;t linked to an advisor name yet, so there&apos;s no pipeline to show. Ask the Owner or Manager to link it in Team &amp; Access.</div>
      ) : funnel ? (
        <FunnelBar title={ownOnly ? 'Your car sales pipeline' : 'Car sales pipeline'} stages={funnel.stages} />
      ) : null}

      {/* Needs you today + Process this month (owner, 16 Dec 2026) — management only */}
      {dash ? (() => {
        const a = dash.attention, p = dash.process
        const items: { label: string; n: number; href: string }[] = [
          { label: '🆘 SOS waiting', n: a.sos, href: '/leads' },
          { label: '📥 Stock requests', n: a.stockReq, href: '/stock' },
          { label: `🔧 Under register — PDS / LSVM not done${a.pds + a.lsvm ? ` (${a.pds} PDS · ${a.lsvm} LSVM)` : ''}`, n: a.pds + a.lsvm, href: '/stock?f=check' },
          { label: 'Loan approved > 3 days, no order', n: a.loanAtRisk, href: '/leads?f=approved' },
          { label: 'Overdue follow-ups', n: a.overdue, href: '/leads?f=overdue' },
          { label: 'Cancelled — no reason', n: a.cancelNoReason, href: '/orders' },
          ...(canApprove ? [{ label: '🙋 Approvals (YES)', n: waiting, href: '/approvals' }] : []),
        ]
        const pc = (x: number, d: number | null) => (d ? `${Math.round((x / d) * 100)}%` : '—')
        const conv = (x: number, d: number) => (d ? `${Math.round((x / d) * 100)}%` : '—')
        const steps = [
          { k: 'Activities', v: p.activities, t: p.activityTarget, href: '/activities', sub: `${pc(p.activities, p.activityTarget)} of the activity rule` },
          { k: 'Leads', v: p.leads, t: p.leadsNeeded, href: '/leads', sub: `${pc(p.leads, p.leadsNeeded)} of leads needed` },
          { k: 'Test drives', v: p.testDrives, t: null, href: '/leads?f=td', sub: `${conv(p.testDrives, p.leads)} of leads` },
          { k: 'Orders', v: p.orders, t: p.orderHiewa, href: '/orders', sub: `${pc(p.orders, p.orderHiewa)} of Hiewa${p.orderToyota ? ` · ${pc(p.orders, p.orderToyota)} of Toyota ${p.orderToyota}` : ''}` },
          { k: 'Sales (firm)', v: p.firm, t: p.salesHiewa, href: '/sales', sub: `${p.registered} registered + ${p.firm - p.registered} tagged / dated${p.noDate ? ` · ${p.noDate} no status or date` : ''}` },
        ]
        return (
          <div className="tss-page">
            <p className="rowlabel">Needs you today</p>
            <div className="attn-strip">
              {items.map(i => (
                <Link key={i.label} href={i.href} className={`attn${i.n ? ' on' : ''}`}><b>{i.n}</b><span>{i.label}</span></Link>
              ))}
            </div>
            <p className="rowlabel">Process this month · activities → leads → orders → sales</p>
            <section className="lb-card model-card">
              <header className="lb-head">
                <div className="lb-tabs"><span className="on lb-tab-static">PROCESS</span></div>
                <span className="lb-title">Lead first {p.leadFirstPct == null ? '—' : `${p.leadFirstPct}%`} of orders · lead details {p.completeness == null ? '—' : `${p.completeness}%`} complete</span>
              </header>
              <div className="proc-row">
                {steps.map((st, i) => (
                  <Link key={st.k} href={st.href} className={`proc-step${st.t != null && st.v < st.t ? ' behind' : ''}`}>
                    {i ? <span className="proc-arrow" aria-hidden="true">→</span> : null}
                    <span className="proc-k">{st.k}</span>
                    <span className="proc-v">{st.v}{st.t != null ? <small> / {st.t}</small> : null}</span>
                    <span className="proc-s">{st.sub}</span>
                  </Link>
                ))}
              </div>
            </section>
          </div>
        )
      })() : null}

      {/* Order (owner's choice): ① KPI scorecard → ② By model → ③ Advisor commitments */}
      {/* ① KPI scorecard — management only */}
      {kpi ? <KpiScorecard cards={kpi.cards} month={kpi.month} canEdit={role === 'owner' || role === 'manager'} tss={tss} sales={kpi.sales} firm={dash ? { firm: dash.process.firm, registered: dash.process.registered, noDate: dash.process.noDate } : null} /> : null}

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
          <ModelBoard rows={models} tss={tss?.byGroup ?? null} tssTarget={tss?.target ?? 15} monthTargets={modelTargets} supply={supply} slowest={dash?.slowest ?? null} monthLabel={new Date(Date.now() + 8 * 3600_000).toLocaleDateString('en-MY', { month: 'short', timeZone: 'UTC' })} />
        </div>
      ) : null}

      {/* ③ Advisor commitments — management sees all, an advisor sees their own */}
      {sa && sa.rows.length && showKpi ? (
        <div className="tss-page">
          <p className="rowlabel">Advisor commitments — {new Date(Date.UTC(sa.year, sa.month - 1, 1)).toLocaleDateString('en-MY', { month: 'short', timeZone: 'UTC' })} &amp; year to date</p>
          <CommitBoard
            monthLabel={new Date(Date.UTC(sa.year, sa.month - 1, 1)).toLocaleDateString('en-MY', { month: 'short', timeZone: 'UTC' })}
            canViewAs={role === 'owner' || role === 'manager'}
            targets={{ tss: tss?.target ?? 15, ssi: SSI_TARGET, nps: NPS_TARGET }}
            entries={sa.rows.map(r => ({
              short: r.short, full: r.full, toyotaId: r.toyotaId,
              mtd: { sales: r.salesMtd, commit: r.commitMtd, expected: r.expectedToday, orders: r.ordersMtd, orderCommit: r.orderCommitMtd },
              ytd: { sales: r.salesYtd, commit: r.commitYtd || null },
              productivity: r.productivity, productivityTarget: r.productivityTarget, productivityPct: r.productivityPct, activeMonths: r.activeMonths, ytdProdTarget: r.ytdProdTarget,
              openOrders: r.openOrders, matchedOrders: r.matchedOrders, forecast: r.forecast,
              tssPct: tss?.byAdvisor[r.short]?.pct ?? null,
              saSsi: ssiBySa?.[r.short]?.sa ?? null,
              nps: ssiBySa?.[r.short]?.nps ?? null,
              process: dash?.bySa[r.short] ?? null,
            }))}
          />
        </div>
      ) : sa && sa.rows.length ? <SaCommitments rows={sa.rows} month={sa.month} own={ownOnly} /> : null}

      {/* Row 2 — the money + the 🙋 count (hidden from Advisors) */}
      {showMoney ? (<>
      {/* The Money — Disbursement, FFS and one spare box are placeholders for the Owner's next build. */}
      <p className="rowlabel">The Money</p>
      <div className="kpi-grid">
        {dash ? (
          <Link href="/cash-in" className={`kpi-card kpi-link ${dash.disb.overdue ? 'behind' : 'ahead'}`}>
            <p className="kpi-label">Disbursement</p>
            <div className="kpi-main"><span className="kpi-pct">{rm(dash.disb.waitingRm)}</span></div>
            <p className="kpi-line">waiting on banks · {dash.disb.waitingCars} cars</p>
            <p className="kpi-foot">{dash.disb.notSubmitted} docs not submitted{dash.disb.overdue ? ` · ${dash.disb.overdue} bank overdue` : ''}</p>
          </Link>
        ) : (
          <div className="kpi-card kpi-soon"><p className="kpi-label">Disbursement</p><p className="kpi-soon-t">—</p><p className="kpi-foot">Bank money in / waiting</p></div>
        )}
        <div className="kpi-card kpi-soon">
          <p className="kpi-label">FFS carried</p>
          <p className="kpi-soon-t">Coming soon</p>
          <p className="kpi-foot">FFS stock &amp; cost</p>
        </div>
        {comm ? (() => {
          const c = comm.sas.reduce((n, x) => n + x.certainRm, 0), pss = comm.sas.reduce((n, x) => n + x.possibleRm, 0)
          return (
            <Link href="/commission" className="kpi-card kpi-link">
              <p className="kpi-label">Commission (estimate)</p>
              <div className="kpi-main"><span className="kpi-pct">RM {Math.round(c).toLocaleString('en-MY')}</span></div>
              <p className="kpi-line">certain · + RM {Math.round(pss).toLocaleString('en-MY')} if all on the way register</p>
              <p className="kpi-foot">{comm.configMissing ? 'Rates not filled in yet — Comm Rates' : 'Open Commission'}</p>
            </Link>
          )
        })() : (
          <div className="kpi-card kpi-soon"><p className="kpi-label">Commission (estimate)</p><p className="kpi-soon-t">—</p><p className="kpi-foot">Open Commission</p></div>
        )}
        <div className="kpi-card kpi-soon">
          <p className="kpi-label">Spare</p>
          <p className="kpi-soon-t">Reserved</p>
          <p className="kpi-foot">To be decided</p>
        </div>
        <div className="kpi-card kpi-soon">
          <p className="kpi-label">Spare</p>
          <p className="kpi-soon-t">Reserved</p>
          <p className="kpi-foot">For the next money measure</p>
        </div>
      </div>
      </>) : null}
    </>
  )
}
