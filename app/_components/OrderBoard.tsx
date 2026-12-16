'use client'

// Orders tab › "SA bookings" leaderboard (replaces the bar chart). Same card look as the
// Dashboard boards. Two tabs:
//   • This month — bookings taken this month vs the SA's order commitment (Targets &
//     Commitments › SA); dotted 100% line; pace (expected by today) once commitments exist.
//   • Open book  — the SA's open bookings needing attention: aged > 90 days, not matched to a
//     car, no LoU; ranked most-to-follow-up first.
// Clicking a name filters the bookings table below to that SA.
import { useState } from 'react'
import Link from 'next/link'

export type OrderBoardEntry = {
  sa: string
  href: string
  month: { booked: number; open: number; tagged: number; converted: number; cancelled: number; noLead?: number; commit: number | null; expected: number | null }
  book: { open: number; matched: number; aged: number; oldest: number | null; noLou: number }
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (s: string) => s.slice(0, 2).toUpperCase()

export default function OrderBoard({ entries, monthLabel, active, aged = 90 }: { entries: OrderBoardEntry[]; monthLabel: string; active?: string | null; aged?: number }) {
  const [tab, setTab] = useState<'month' | 'book'>('month')
  const hasCommits = entries.some(e => e.month.commit != null)
  const pctOf = (e: OrderBoardEntry) => (e.month.commit ? Math.round((e.month.booked / e.month.commit) * 1000) / 10 : null)

  // This month: % of commitment (or orders when no commitments yet).
  // Open book: most orders aged > 90 days first, then the oldest order (owner's call, 16 Dec 2026).
  const ranked = [...entries].sort((a, b) =>
    tab === 'month'
      ? hasCommits
        ? (pctOf(b) ?? -1) - (pctOf(a) ?? -1) || b.month.booked - a.month.booked
        : b.month.booked - a.month.booked || a.sa.localeCompare(b.sa)
      : b.book.aged - a.book.aged || (b.book.oldest ?? 0) - (a.book.oldest ?? 0) || a.sa.localeCompare(b.sa),
  )
  const lineAt = tab === 'month' && hasCommits ? ranked.findIndex(e => (pctOf(e) ?? -1) < 100) : -1
  const half = Math.ceil(ranked.length / 2)
  const red = (bad: boolean) => (bad ? 'neg' : '')

  const Row = ({ e, i }: { e: OrderBoardEntry; i: number }) => {
    const p = pctOf(e)
    const rank = i + 1
    const cls = ['lb-row']
    if (tab === 'month' && rank <= 3) cls.push(`lb-top${rank}`)
    else if ((i % half) % 2 === 0) cls.push('lb-band')
    if (tab === 'book' && i === 0 && e.book.aged > 0) cls.push('lb-weak')
    if (active === e.sa) cls.push('lb-mine')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{tab === 'month' && rank <= 3 ? MEDAL[rank - 1] : `#${rank}`}</span>
        <span className="lb-av" style={{ background: tone(e.sa) }}>{initials(e.sa)}</span>
        <span className="lb-name">
          <Link href={e.href} className="mb-link" title={`Show ${e.sa}'s bookings`}>{e.sa}</Link>
          {tab === 'month' ? (
            <span className="mb-line">
              <b>Order</b> {e.month.booked}{e.month.commit != null ? ` / ${e.month.commit} commit` : ''} · {e.month.open} open · {e.month.tagged} tagged · {e.month.converted} converted{e.month.cancelled ? <> · <span className="neg">{e.month.cancelled} cancelled</span></> : null}
              {e.month.noLead ? <> · <span className="neg">{e.month.noLead} without a lead first</span></> : null}
              {e.month.expected != null ? <> · <span className={red(e.month.booked < e.month.expected)}>{e.month.expected} expected by today</span></> : null}
            </span>
          ) : (
            <span className="mb-line">
              <b>Outstanding</b> {e.book.open} · {e.book.matched} matched · <span className={red(e.book.open - e.book.matched > 0)}>{e.book.open - e.book.matched} not matched</span>
              {' '}· <span className={red(e.book.aged > 0)}>{e.book.aged} aged &gt; {aged} days</span>
              {e.book.oldest != null ? <> · oldest <span className={red(e.book.oldest > aged)}>{e.book.oldest} days</span></> : null}
              {' '}· <span className={red(e.book.noLou > 0)}>{e.book.noLou} without LoU</span>
            </span>
          )}
        </span>
        <span className={`lb-pts${tab === 'month' && p != null && p < 100 ? ' lb-below' : ''}${tab === 'book' && e.book.aged ? ' lb-below' : ''}`}>
          {tab === 'month'
            ? p != null ? `${p}%` : <>{e.month.booked}<small> orders</small></>
            : <>{e.book.aged}<small> aged</small></>}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card model-board">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {([['month', 'This month'], ['book', 'Open book']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">{tab === 'month' ? `SA bookings · ${monthLabel}` : `SA outstanding orders (before ${monthLabel}) · most to follow up first`}</span>
      </header>
      {tab === 'month' && !hasCommits ? (
        <p className="lb-note">No {monthLabel} order commitments in Targets &amp; Commitments (SA tab) yet — ranked by orders; % and pace appear once they’re filled in.</p>
      ) : null}
      <div className="lb-cols">
        {[ranked.slice(0, half), ranked.slice(half)].map((col, ci) => (
          <div key={ci}>
            {col.map((e, j) => {
              const i = ci === 0 ? j : j + half
              return (
                <div key={e.sa}>
                  {i === lineAt ? <div className="lb-bench" role="separator"><span>100% of order commitment — below this line is behind</span></div> : null}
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
