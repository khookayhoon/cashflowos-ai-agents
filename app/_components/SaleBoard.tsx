'use client'

// Sales tab › "SA sales" leaderboard (same card look as the Orders / Dashboard boards). Two tabs:
//   • This month — cars registered this month + cars on the way (open bookings with a car linked)
//     = forecast; % of the SA's sales commitment once the Targets sheet has it (dotted 100% line).
//   • YTD        — cars registered this year vs the productivity target (4.5 a month; John 4.0),
//     ranked by productivity %.
// Clicking a name filters the sales list below to that SA.
import { useState } from 'react'
import Link from 'next/link'

export type SaleBoardEntry = {
  sa: string
  href: string
  month: { registered: number; coming: number; forecast: number; commit: number | null; expected: number | null; dated?: number; noDate?: number }
  ytd: { registered: number; productivity: number; target: number | null; pct: number | null; expected: number | null; months: number }
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (s: string) => s.slice(0, 2).toUpperCase()

export default function SaleBoard({ entries, monthLabel, active }: { entries: SaleBoardEntry[]; monthLabel: string; active?: string | null }) {
  const [tab, setTab] = useState<'month' | 'ytd'>('month')
  const hasCommits = entries.some(e => e.month.commit != null)
  const monthPct = (e: SaleBoardEntry) => (e.month.commit ? Math.round((e.month.registered / e.month.commit) * 1000) / 10 : null)
  const pctOf = (e: SaleBoardEntry) => (tab === 'month' ? monthPct(e) : e.ytd.pct)

  const ranked = [...entries].sort((a, b) =>
    tab === 'month'
      ? hasCommits
        ? (monthPct(b) ?? -1) - (monthPct(a) ?? -1) || b.month.registered - a.month.registered
        : b.month.registered - a.month.registered || b.month.forecast - a.month.forecast || a.sa.localeCompare(b.sa)
      : (b.ytd.pct ?? -1) - (a.ytd.pct ?? -1) || b.ytd.registered - a.ytd.registered || a.sa.localeCompare(b.sa),
  )
  const showLine = tab === 'ytd' || hasCommits
  const lineAt = showLine ? ranked.findIndex(e => (pctOf(e) ?? -1) < 100) : -1
  const half = Math.ceil(ranked.length / 2)
  const red = (bad: boolean) => (bad ? 'neg' : '')

  const Row = ({ e, i }: { e: SaleBoardEntry; i: number }) => {
    const p = pctOf(e)
    const rank = i + 1
    const cls = ['lb-row']
    if (rank <= 3) cls.push(`lb-top${rank}`)
    else if ((i % half) % 2 === 0) cls.push('lb-band')
    if (active === e.sa) cls.push('lb-mine')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{rank <= 3 ? MEDAL[rank - 1] : `#${rank}`}</span>
        <span className="lb-av" style={{ background: tone(e.sa) }}>{initials(e.sa)}</span>
        <span className="lb-name">
          <Link href={e.href} className="mb-link" title={`Show ${e.sa}'s sales`}>{e.sa}</Link>
          {tab === 'month' ? (
            <span className="mb-line">
              <b>Registered</b> {e.month.registered}{e.month.commit != null ? ` / ${e.month.commit} commit` : ''}
              {e.month.expected != null ? <> · <span className={red(e.month.registered < e.month.expected)}>{e.month.expected} expected by today</span>
                {/* Shortfall vs today's pace (owner, 17 Dec 2026) */}
                {e.month.registered < e.month.expected
                  ? <b className="neg"> ({e.month.expected - e.month.registered} short)</b>
                  : e.month.registered > e.month.expected ? <span className="pct-ok"> (+{e.month.registered - e.month.expected} ahead)</span> : <span className="pct-ok"> (on pace)</span>}</> : null}
              {' '}· {e.month.coming} on the way{e.month.coming ? <> ({e.month.dated ?? 0} registering this month{e.month.noDate ? <>, <span className="neg">{e.month.noDate} no date</span></> : null})</> : null} · forecast <b>{e.month.forecast}</b>
              {e.month.commit != null ? <span className={red(e.month.forecast < e.month.commit)}> vs {e.month.commit}</span> : null}
              {e.month.commit != null && e.month.forecast < e.month.commit ? <b className="neg"> — {e.month.commit - e.month.forecast} short at month-end</b> : null}
            </span>
          ) : (
            <span className="mb-line">
              <b>Registered</b> {e.ytd.registered}{e.ytd.expected != null ? <> / <span className={red(e.ytd.registered < e.ytd.expected)}>{e.ytd.expected} expected</span></> : null} in {e.ytd.months} months
              {' '}· <span className={red(e.ytd.target != null && e.ytd.productivity < e.ytd.target)}>{e.ytd.productivity}</span> cars/month vs {e.ytd.target ?? '—'} target
            </span>
          )}
        </span>
        <span className={`lb-pts${p != null && p < 100 ? ' lb-below' : ''}`}>
          {p != null ? `${p}%` : (() => { const n = tab === 'month' ? e.month.registered : e.ytd.registered; return <>{n}<small> car{n === 1 ? '' : 's'}</small></> })()}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card model-board">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {([['month', 'This month'], ['ytd', 'YTD']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">{tab === 'month' ? `SA sales · ${monthLabel}` : 'SA productivity · year to date'}</span>
      </header>
      {tab === 'month' && !hasCommits ? (
        <p className="lb-note">No {monthLabel} sales commitments in Targets &amp; Commitments (SA tab) yet — ranked by cars registered; % and pace appear once they’re filled in.</p>
      ) : null}
      <div className="lb-cols">
        {[ranked.slice(0, half), ranked.slice(half)].map((col, ci) => (
          <div key={ci}>
            {col.map((e, j) => {
              const i = ci === 0 ? j : j + half
              return (
                <div key={e.sa}>
                  {i === lineAt ? (
                    <div className="lb-bench" role="separator"><span>{tab === 'month' ? '100% of sales commitment' : '100% of productivity target'} — below this line is behind</span></div>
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
