'use client'

// Dashboard "Advisor commitments" as a leaderboard card (same look as the TSS / SSI / By model boards).
// MTD / YTD tabs, ranked by % of the advisor's commitment (Targets & Commitments sheet, SA tab),
// a dotted 100% line, MTD pace, pipeline + month-end forecast, and one scorecard line
// (TSS %, SA SSI, NPS YTD; red when below target). Clicking a name opens that advisor's dashboard.
import { useState } from 'react'
import Link from 'next/link'

export type CommitEntry = {
  short: string
  full: string | null
  toyotaId: string | null
  mtd: { sales: number; commit: number | null; expected: number | null; orders: number; orderCommit: number | null }
  ytd: { sales: number; commit: number | null }
  productivity: number
  productivityTarget: number | null
  productivityPct: number | null
  activeMonths: number
  ytdProdTarget: number | null
  openOrders: number
  matchedOrders: number
  forecast: number
  tssPct: number | null
  saSsi: number | null
  nps: number | null
  process?: { leads: number; leadTarget: number | null; overdue: number; leadFirstPct: number | null; completeness: number | null; sos: number; noDate: number } | null
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (e: CommitEntry) => {
  const w = (e.full || e.short).replace(/\b(BIN|BINTI|A\/L|A\/P|@)\b/gi, ' ').split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase()
}

export default function CommitBoard({
  entries,
  monthLabel,
  canViewAs,
  targets,
}: {
  entries: CommitEntry[]
  monthLabel: string
  canViewAs: boolean
  targets: { tss: number; ssi: number; nps: number }
}) {
  const [tab, setTab] = useState<'mtd' | 'ytd' | 'process'>('mtd')
  // MTD: % of this month's commitment. YTD: productivity (cars/month) as % of the advisor's target.
  const pctOf = (e: CommitEntry) => (tab === 'mtd' ? (e.mtd.commit ? Math.round((e.mtd.sales / e.mtd.commit) * 1000) / 10 : null) : tab === 'ytd' ? e.productivityPct : e.process?.leadFirstPct ?? null)
  const ranked = [...entries].sort((a, b) => {
    const pa = pctOf(a), pb = pctOf(b)
    if (pa == null || pb == null) return pa == null && pb == null ? (tab === 'mtd' ? b.mtd.sales - a.mtd.sales : b.ytd.sales - a.ytd.sales) : pa == null ? 1 : -1
    return pb - pa || a.short.localeCompare(b.short)
  })
  const withPct = ranked.filter(e => pctOf(e) != null)
  const weakest = withPct.length > 1 ? withPct[withPct.length - 1] : null
  const lineAt = withPct.length ? ranked.findIndex(e => (pctOf(e) ?? -1) < 100) : -1
  const missing = entries.filter(e => e.mtd.commit == null).length

  const Row = ({ e, i }: { e: CommitEntry; i: number }) => {
    const p = pctOf(e)
    const rank = p == null ? null : ranked.findIndex(x => pctOf(x) === p) + 1
    const cls = ['lb-row']
    const medals = tab !== 'process' // the Process tab ranks worst-first discipline gaps — no medals
    if (medals && rank != null && rank <= 3) cls.push(`lb-top${rank}`)
    else if (i % 2 === 0) cls.push('lb-band')
    if (weakest === e) cls.push('lb-weak')
    const behindPace = e.mtd.expected != null && e.mtd.sales < e.mtd.expected
    const red = (bad: boolean) => (bad ? 'neg' : '')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{rank == null ? '·' : medals && rank <= 3 ? MEDAL[rank - 1] : `#${rank}`}</span>
        <span className="lb-av" style={{ background: tone(e.short) }}>{initials(e)}</span>
        <span className="lb-name">
          {canViewAs ? <Link href={`/?as=${encodeURIComponent(e.short)}`} className="mb-link">{e.short}</Link> : e.short}
          {e.toyotaId ? <span className="lb-id">SA #{e.toyotaId}</span> : null}
          {tab === 'process' ? (
            <span className="mb-line">
              <b>Leads</b> <span className={red(e.process != null && e.process.leadTarget != null && e.process.leads < e.process.leadTarget)}>{e.process?.leads ?? 0}{e.process?.leadTarget != null ? ` / ${e.process.leadTarget}` : ''}</span>
              {' '}· <span className={red((e.process?.overdue ?? 0) > 0)}>{e.process?.overdue ?? 0} overdue follow-ups</span>
              {' '}· lead first <span className={red(e.process?.leadFirstPct != null && e.process.leadFirstPct < 100)}>{e.process?.leadFirstPct == null ? '—' : `${e.process.leadFirstPct}%`}</span>
              {' '}· details <span className={red(e.process?.completeness != null && e.process.completeness < 80)}>{e.process?.completeness == null ? '—' : `${e.process.completeness}%`}</span>
              {' '}· {e.process?.sos ?? 0} SOS · <span className={red((e.process?.noDate ?? 0) > 0)}>{e.process?.noDate ?? 0} cars no target reg date</span>
            </span>
          ) : tab === 'mtd' ? (
            <>
              <span className="mb-line">
                <b>Sales</b> {e.mtd.sales} / {e.mtd.commit ?? '—'}
                {e.mtd.expected != null ? <> · <span className={red(behindPace)}>{e.mtd.expected} expected by today</span></> : null}
                {' '}· bookings {e.mtd.orders} / {e.mtd.orderCommit ?? '—'} commit
              </span>
              <span className="mb-line">
                <b>Pipeline</b> {e.openOrders} open booking{e.openOrders === 1 ? '' : 's'} · {e.matchedOrders} with a car · forecast <b>{e.forecast}</b>
                {e.mtd.commit != null ? <span className={red(e.forecast < e.mtd.commit)}> vs {e.mtd.commit}</span> : null}
              </span>
            </>
          ) : (
            <span className="mb-line">
              <b>Productivity</b> <span className={red(e.productivityTarget != null && e.productivity < e.productivityTarget)}>{e.productivity}</span> cars/month vs {e.productivityTarget ?? '—'} target
              {' '}· {e.ytd.sales} sold / {e.ytdProdTarget ?? '—'} expected in {e.activeMonths} months
            </span>
          )}
          <span className="mb-line">
            <b>Scorecard</b> TSS <span className={red(e.tssPct != null && e.tssPct < targets.tss)}>{e.tssPct == null ? '—' : `${e.tssPct}%`}</span>
            {' '}· SA SSI <span className={red(e.saSsi != null && e.saSsi < targets.ssi)}>{e.saSsi == null ? '—' : e.saSsi.toFixed(2)}</span>
            {' '}· NPS <span className={red(e.nps != null && e.nps < targets.nps)}>{e.nps == null ? '—' : e.nps.toFixed(2)}</span>
          </span>
        </span>
        <span className={`lb-pts${p != null && p < 100 ? ' lb-below' : ''}`}>
          {p == null ? <>{tab === 'mtd' ? e.mtd.sales : e.ytd.sales}<small> sold</small></> : `${p}%`}
          {weakest === e ? <small className="lb-tag"> weakest</small> : null}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card model-board commit-board">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {(['mtd', 'ytd', 'process'] as const).map(k => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">{tab === 'mtd' ? `Sales vs commitment · ${monthLabel}` : tab === 'ytd' ? 'Productivity vs target · year to date' : `Process · lead first, follow-ups, details · ${monthLabel}`}</span>
      </header>
      {tab === 'mtd' && missing > 0 ? (
        <p className="commit-missing">
          {monthLabel} commitments missing for {missing} of {entries.length}{' '}advisors — fill the SA tab of the Targets &amp; Commitments sheet (KKH OS reads it on every sync).
        </p>
      ) : null}
      <div className="lb-cols">
        {[ranked.slice(0, Math.ceil(ranked.length / 2)), ranked.slice(Math.ceil(ranked.length / 2))].map((col, ci) => (
          <div key={ci}>
            {col.map((e, j) => {
              const i = ci === 0 ? j : j + Math.ceil(ranked.length / 2)
              return (
                <div key={e.short}>
                  {i === lineAt ? (
                    <div className="lb-bench" role="separator"><span>{tab === 'mtd' ? '100% of commitment' : tab === 'ytd' ? '100% of productivity target' : '100% lead first'} — below this line is behind</span></div>
                  ) : null}
                  <Row e={e} i={i} />
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </section>
  )
}
