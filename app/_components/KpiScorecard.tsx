import Link from 'next/link'
import type { KpiCard } from '@/lib/kpi'
import type { TssSummary } from '@/lib/tss'
import { MONTHS } from '@/lib/kpi-defs'

// Dashboard KPI scorecard (Owner / Manager / Executive). Pure presentation.
const n = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('en-MY'))
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
const d2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2)) // SSI / NPS scores: 2 decimals

export default function KpiScorecard({ cards, month, canEdit, tss }: { cards: KpiCard[]; month: number; canEdit: boolean; tss?: TssSummary | null }) {
  const noTargets = cards.every(c => !c.hasTarget)
  return (
    <>
      <p className="rowlabel">KPI scorecard — YTD to {MONTHS[month - 1]}</p>
      {noTargets ? (
        <div className="banner info">
          No targets yet — fill the Outlet tab in the <b>Targets &amp; Commitments</b> Google Sheet; KKH OS reads it on every sync.{canEdit ? <> <Link href="/targets">See what was read</Link>.</> : ''}
        </div>
      ) : null}
      <div className="kpi-grid">
        {cards.map(c => c.key === 'tss' && tss ? (
          // TSS: Sales-team TSS ÷ cars sold (by registration date) vs the target ratio.
          <div key={c.key} className={`kpi-card ${tss.ytd.pct == null ? '' : tss.ytd.pct >= tss.target ? 'ahead' : 'behind'}`}>
            <p className="kpi-label"><Link href="/tss">{c.label}</Link></p>
            <div className="kpi-main">
              <span className="kpi-pct">{tss.ytd.pct == null ? '—' : `${tss.ytd.pct}%`}</span>
              <span className="kpi-sub">of cars sold YTD · target {tss.target}%</span>
            </div>
            <div className="kpi-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, ((tss.ytd.pct ?? 0) / tss.target) * 100)}%` }} /></div>
            <p className="kpi-line">YTD <b>{n(tss.ytd.tss)}</b> TSS / <b>{n(tss.ytd.cars)}</b> cars · MTD <b>{n(tss.mtd.tss)}</b> / <b>{n(tss.mtd.cars)}</b> ({tss.mtd.pct == null ? '—' : `${tss.mtd.pct}%`})</p>
            <p className="kpi-foot">
              {tss.strongest ? <>🏆 {tss.strongest.name} {tss.strongest.tss} · </> : null}
              {tss.bestPct ? <>🎯 {tss.bestPct.name} {tss.bestPct.pct}% · </> : null}
              {tss.weakestPct ? <>⚠️ {tss.weakestPct.name} {tss.weakestPct.pct}%</> : null}
            </p>
            <p className="kpi-foot">{tss.belowTarget} advisor{tss.belowTarget === 1 ? '' : 's'} below {tss.target}% · Service TSS {n(tss.serviceYtd)} (not in ratio)</p>
          </div>
        ) : (
          <div key={c.key} className={`kpi-card ${c.onTrack === false ? 'behind' : c.onTrack ? 'ahead' : ''}`}>
            <p className="kpi-label">{c.label}</p>
            {c.kind === 'count' ? (
              <>
                <div className="kpi-main">
                  <span className="kpi-pct">{c.pct == null ? '—' : `${c.pct}%`}</span>
                  <span className="kpi-sub">of YTD target</span>
                </div>
                <div className="kpi-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, c.pct ?? 0)}%` }} /></div>
                <p className="kpi-line">Actual <b>{n(c.actual)}</b> · Target <b>{n(c.target)}</b> {c.unit}</p>
                {c.annualTarget != null || c.oapTotal ? <p className="kpi-foot">{c.annualTarget != null ? `Full-year plan ${n(c.annualTarget)}` : ''}{c.oapTotal ? ` · OAP ${n(c.oapTotal)}` : ''}</p> : null}
              </>
            ) : (
              <>
                <div className="kpi-main">
                  <span className="kpi-pct">{c.gapPoints == null ? '—' : `${signed(c.gapPoints)} pts`}</span>
                  <span className="kpi-sub">YTD avg vs target</span>
                </div>
                <p className="kpi-line">YTD avg <b>{d2(c.actual)}</b> · Target <b>{d2(c.target)}</b></p>
                <p className="kpi-foot">
                  {c.latest ? <>Latest ({MONTHS[c.latest.month - 1]}): <b>{d2(c.latest.value)}</b>{c.latestGap != null ? ` (${signed(c.latestGap)} pts)` : ''}</> : null}
                </p>
              </>
            )}
            {!c.hasActual ? <p className="kpi-wait">Waiting for data — {c.source}.</p> : null}
            {!c.hasTarget && c.hasActual ? <p className="kpi-wait">No target set.</p> : null}
          </div>
        ))}
      </div>
    </>
  )
}
