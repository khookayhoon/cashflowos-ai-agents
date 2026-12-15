import Link from 'next/link'
import type { KpiCard, SalesSummary } from '@/lib/kpi'
import type { TssSummary } from '@/lib/tss'
import { MONTHS } from '@/lib/kpi-defs'

// Dashboard KPI scorecard (Owner / Manager / Executive). Pure presentation.
const n = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('en-MY'))
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
const d2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2)) // SSI / NPS scores: 2 decimals

export default function KpiScorecard({ cards, month, canEdit, tss, sales }: { cards: KpiCard[]; month: number; canEdit: boolean; tss?: TssSummary | null; sales?: SalesSummary | null }) {
  // Owner's layout — row 1: YTD vs OAP · YTD vs Hiewa target · MTD sales · TSS · Outlet SSI;
  // row 2: SA SSI · Outlet NPS · 1st-year insurance · subsequent-year insurance.
  const ORDER = ['ytd_oap', 'oap_sales', 'mtd_sales', 'tss', 'outlet_ssi', 'sa_ssi', 'outlet_nps', 'ins_1st', 'ins_sub']
  const pctOf = (a: number, b: number | null) => (b ? Math.round((a / b) * 1000) / 10 : null)
  const extra: Record<string, KpiCard> = {}
  const base = cards[0]
  if (sales && base) {
    const p = pctOf(sales.ytd, sales.oap)
    extra.ytd_oap = { ...base, key: 'ytd_oap', label: 'YTD Sales vs OAP', kind: 'count', hasTarget: sales.oap != null, hasActual: true, actual: sales.ytd, target: sales.oap, annualTarget: null, oapTotal: undefined, pct: p, onTrack: p == null ? null : p >= 100, unit: 'units' }
    const m = pctOf(sales.mtd, sales.mtdTarget)
    extra.mtd_sales = { ...base, key: 'mtd_sales', label: `MTD Sales — ${MONTHS[month - 1]}`, kind: 'count', hasTarget: sales.mtdTarget != null, hasActual: true, actual: sales.mtd, target: sales.mtdTarget, annualTarget: null, oapTotal: undefined, pct: m, onTrack: m == null ? null : m >= 100, unit: 'units' }
  }
  const byKey = new Map(cards.map(c => [c.key, c]))
  const ordered = [...ORDER.map(k => extra[k] ?? byKey.get(k)).filter((c): c is KpiCard => !!c), ...cards.filter(c => !ORDER.includes(c.key))]
  const subOf = (c: KpiCard) => (c.key === 'ytd_oap' ? 'of full-year OAP' : c.key === 'mtd_sales' ? (c.hasTarget ? 'of this month’s target' : 'registered this month') : 'of YTD target')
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
        {ordered.map(c => c.key === 'tss' && tss ? (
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
                  <span className="kpi-pct">{c.pct == null ? (c.key === 'mtd_sales' ? n(c.actual) : '—') : `${c.pct}%`}</span>
                  <span className="kpi-sub">{subOf(c)}</span>
                </div>
                <div className="kpi-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, c.pct ?? 0)}%` }} /></div>
                <p className="kpi-line">Actual <b>{n(c.actual)}</b> · Target <b>{n(c.target)}</b> {c.unit}</p>
                {c.key === 'ytd_oap' && c.target != null ? <p className="kpi-foot">{n(Math.max(0, (c.target ?? 0) - (c.actual ?? 0)))} to go for the full-year OAP</p> : null}
                {c.key === 'oap_sales' && c.annualTarget != null ? <p className="kpi-foot">Full-year Hiewa target {n(c.annualTarget)}</p> : null}
                {c.key === 'mtd_sales' && !c.hasTarget ? <p className="kpi-foot">No {MONTHS[month - 1]} target in the Targets &amp; Commitments sheet</p> : null}
              </>
            ) : (
              <>
                <div className="kpi-main">
                  <span className="kpi-pct">{d2(c.actual)}</span>
                  <span className="kpi-sub">YTD</span>
                </div>
                <p className="kpi-line"><b>{c.gapPoints == null ? '—' : `${signed(c.gapPoints)} pts`}</b> vs target · Target <b>{d2(c.target)}</b></p>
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
