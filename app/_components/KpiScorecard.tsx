import Link from 'next/link'
import type { KpiCard, SalesSummary } from '@/lib/kpi'
import type { TssSummary } from '@/lib/tss'
import { MONTHS } from '@/lib/kpi-defs'

// Dashboard KPI scorecard (Owner / Manager / Executive). Pure presentation.
// Owner's layout — row 1: YTD vs OAP · YTD vs Hiewa target · MTD sales (with pace) · TSS · Outlet SSI;
// row 2: SA SSI · Outlet NPS · insurance boxes (hidden until there is insurance data).
// Every box opens its tab.
const n = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('en-MY'))
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
const d2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2)) // SSI / NPS scores: 2 decimals

const HREF: Record<string, string> = {
  ytd_oap: '/sales', oap_sales: '/sales', mtd_sales: '/sales', tss: '/tss',
  outlet_ssi: '/ssi-nps', sa_ssi: '/ssi-nps', outlet_nps: '/ssi-nps?show=detractors',
  ins_1st: '/insurance-renewal', ins_sub: '/insurance-renewal',
}

export default function KpiScorecard({ cards, month, canEdit, tss, sales, firm }: { cards: KpiCard[]; month: number; canEdit: boolean; tss?: TssSummary | null; sales?: SalesSummary | null; firm?: { firm: number; registered: number; noDate: number } | null }) {
  const ORDER = ['ytd_oap', 'oap_sales', 'mtd_sales', 'tss', 'outlet_ssi', 'sa_ssi', 'outlet_nps', 'ins_1st', 'ins_sub']
  const pctOf = (a: number, b: number | null) => (b ? Math.round((a / b) * 1000) / 10 : null)
  const extra: Record<string, KpiCard> = {}
  const base = cards[0]
  if (sales && base) {
    const p = pctOf(sales.ytd, sales.oap)
    extra.ytd_oap = { ...base, key: 'ytd_oap', label: 'YTD Sales vs OAP', kind: 'count', hasTarget: sales.oap != null, hasActual: true, actual: sales.ytd, target: sales.oap, annualTarget: null, oapTotal: undefined, pct: p, onTrack: p == null ? null : p >= 100, unit: 'units' }
    const m = pctOf(sales.mtd, sales.mtdTarget)
    // MTD is judged against the pace for today, not the whole month's target.
    const onPace = sales.expectedToday != null ? sales.mtd >= sales.expectedToday : null
    extra.mtd_sales = { ...base, key: 'mtd_sales', label: `MTD Sales — ${MONTHS[month - 1]}`, kind: 'count', hasTarget: sales.mtdTarget != null, hasActual: true, actual: sales.mtd, target: sales.mtdTarget, annualTarget: null, oapTotal: undefined, pct: m, onTrack: onPace, unit: 'units' }
  }
  const byKey = new Map(cards.map(c => [c.key, c]))
  // Insurance boxes stay hidden until an insurance export brings data (or a target is set).
  const show = (c: KpiCard) => !(c.key.startsWith('ins_') && !c.hasActual && !c.hasTarget)
  const ordered = [...ORDER.map(k => extra[k] ?? byKey.get(k)).filter((c): c is KpiCard => !!c), ...cards.filter(c => !ORDER.includes(c.key))].filter(show)
  const subOf = (c: KpiCard) => (c.key === 'ytd_oap' ? 'of full-year OAP' : c.key === 'mtd_sales' ? (c.hasTarget ? 'of this month’s target' : 'registered this month') : 'of YTD target')
  const noTargets = cards.every(c => !c.hasTarget)

  const body = (c: KpiCard) => {
    if (c.key === 'tss' && tss) {
      return (
        <>
          <p className="kpi-label">{c.label}</p>
          <div className="kpi-main">
            <span className="kpi-pct">{tss.ytd.pct == null ? '—' : `${tss.ytd.pct}%`}</span>
            <span className="kpi-sub">of cars sold YTD · target {tss.target}%</span>
          </div>
          <div className="kpi-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, ((tss.ytd.pct ?? 0) / tss.target) * 100)}%` }} /></div>
          <p className="kpi-line">YTD <b>{n(tss.ytd.tss)}</b> TSS / <b>{n(tss.ytd.cars)}</b> cars · MTD <b>{n(tss.mtd.tss)}</b> / <b>{n(tss.mtd.cars)}</b> ({tss.mtd.pct == null ? '—' : `${tss.mtd.pct}%`})</p>
          <p className="kpi-foot">
            <span className={tss.belowTarget ? 'kpi-warn' : ''}>{tss.belowTarget} advisor{tss.belowTarget === 1 ? '' : 's'} below {tss.target}%</span>
          </p>
        </>
      )
    }
    if (c.kind === 'count') {
      const isMtd = c.key === 'mtd_sales' && sales
      return (
        <>
          <p className="kpi-label">{c.label}</p>
          <div className="kpi-main">
            <span className="kpi-pct">{c.pct == null ? (c.key === 'mtd_sales' ? n(c.actual) : '—') : `${c.pct}%`}</span>
            <span className="kpi-sub">{subOf(c)}</span>
          </div>
          <div className="kpi-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, c.pct ?? 0)}%` }} />
            {isMtd && sales.expectedToday != null && sales.mtdTarget ? (
              <i className="kpi-pace" style={{ left: `${Math.min(100, (sales.expectedToday / sales.mtdTarget) * 100)}%` }} title="Expected by today" />
            ) : null}
          </div>
          <p className="kpi-line">Actual <b>{n(c.actual)}</b> · Target <b>{n(c.target)}</b> {c.unit}</p>
          {c.key === 'ytd_oap' && c.target != null ? <p className="kpi-foot">{n(Math.max(0, (c.target ?? 0) - (c.actual ?? 0)))} to go for the full-year OAP</p> : null}
          {c.key === 'oap_sales' && c.target != null && c.actual != null ? (
            <p className="kpi-foot">
              {c.actual < c.target ? <span className="kpi-warn">Short by {n(c.target - c.actual)} units</span> : <>Ahead by {n(c.actual - c.target)} units</>}
              {c.annualTarget != null ? <> · full-year Hiewa target {n(c.annualTarget)}</> : null}
            </p>
          ) : null}
          {isMtd ? (
            <>
              {sales.expectedToday != null ? (
                <p className="kpi-foot">
                  <span className={sales.mtd < sales.expectedToday ? 'kpi-warn' : ''}>
                    {n(sales.mtd)} vs {n(sales.expectedToday)} expected by today
                  </span>{' '}
                  (day {sales.day} of {sales.daysInMonth})
                </p>
              ) : (
                <p className="kpi-foot">No {MONTHS[month - 1]} target in the Targets &amp; Commitments sheet</p>
              )}
              {firm ? (
                <p className="kpi-foot">Firm forecast: <b>{n(firm.firm)}</b> ({n(firm.registered)} registered + {n(firm.firm - firm.registered)} tagged / dated on the Orders tab){firm.noDate ? <> · <span className="neg">{n(firm.noDate)} car{firm.noDate === 1 ? '' : 's'} with no status or target reg date</span></> : null}</p>
              ) : (
                <p className="kpi-foot">Orders in hand: <b>{n(sales.openOrders)}</b> bookings · <b>{n(sales.matchedOrders)}</b> with a car matched</p>
              )}
            </>
          ) : null}
        </>
      )
    }
    // score (SSI / NPS)
    const prev = c.extra?.prev
    return (
      <>
        <p className="kpi-label">{c.label}</p>
        <div className="kpi-main">
          <span className="kpi-pct">{d2(c.actual)}</span>
          <span className="kpi-sub">YTD</span>
        </div>
        <p className="kpi-line"><b>{c.gapPoints == null ? '—' : `${signed(c.gapPoints)} pts`}</b> vs target · Target <b>{d2(c.target)}</b></p>
        {prev && prev.value != null && c.actual != null ? (
          <p className="kpi-foot">
            YTD {MONTHS[prev.month - 1]} <b>{d2(prev.value)}</b> → YTD {MONTHS[month - 1]} <b>{d2(c.actual)}</b>{' '}
            <span className={c.actual < prev.value ? 'kpi-warn' : ''}>({signed(Math.round((c.actual - prev.value) * 100) / 100)})</span>
          </p>
        ) : null}
        <p className="kpi-foot">
          {c.latest ? <>Latest ({MONTHS[c.latest.month - 1]}): <b>{d2(c.latest.value)}</b>{c.latestGap != null ? ` (${signed(c.latestGap)} pts)` : ''}</> : null}
        </p>
        {c.extra?.detractors != null ? (
          <p className="kpi-foot"><span className={c.extra.detractors ? 'kpi-warn' : ''}>{c.extra.detractors} detractor{c.extra.detractors === 1 ? '' : 's'}</span> — open the follow-up list</p>
        ) : null}
      </>
    )
  }

  return (
    <>
      <p className="rowlabel">KPI scorecard — YTD to {MONTHS[month - 1]}</p>
      {noTargets ? (
        <div className="banner info">
          No targets yet — fill the Outlet tab in the <b>Targets &amp; Commitments</b> Google Sheet; KKH OS reads it on every sync.{canEdit ? <> <Link href="/targets">See what was read</Link>.</> : ''}
        </div>
      ) : null}
      <div className="kpi-grid">
        {ordered.map(c => {
          const state = c.key === 'tss' && tss
            ? (tss.ytd.pct == null ? '' : tss.ytd.pct >= tss.target ? 'ahead' : 'behind')
            : c.onTrack === false ? 'behind' : c.onTrack ? 'ahead' : ''
          return (
            <Link key={c.key} href={HREF[c.key] ?? '/'} className={`kpi-card kpi-link ${state}`}>
              {body(c)}
              {!c.hasActual ? <p className="kpi-wait">Waiting for data — {c.source}.</p> : null}
              {!c.hasTarget && c.hasActual && c.key !== 'mtd_sales' && c.key !== 'tss' ? <p className="kpi-wait">No target set.</p> : null}
            </Link>
          )
        })}
      </div>
    </>
  )
}
