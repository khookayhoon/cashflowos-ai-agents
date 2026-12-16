'use client'

// Leads tab › SA board (same card look as the other leaderboards). Two tabs:
//   • This month — leads keyed in vs the SA's lead target, test drives, orders, conversion.
//   • Follow-ups — overdue follow-ups (most overdue first) and new leads not contacted in 48 h.
// Clicking a name filters the lead list to that SA.
import { useState } from 'react'
import Link from 'next/link'

export type LeadBoardEntry = {
  sa: string; href: string
  leads: number; target: number | null; td: number; orders: number; lost: number
  overdue: number; oldestOverdue: number | null; stale: number
  completeness: number | null   // average % of required details filled (open leads)
  missing: number               // open leads missing required details
  untouched: number             // open leads not updated for 7 days
  orders_mtd: number; compliant: number; late: number; noLead: number // lead-first rule, this month's orders
  loanFirst: number; approvedNoOrder: number // loan submitted / approved before an order (tracked, not a rule break)
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]

export default function LeadBoard({ entries, monthLabel, active }: { entries: LeadBoardEntry[]; monthLabel: string; active?: string | null }) {
  const [tab, setTab] = useState<'month' | 'follow' | 'process'>('month')
  const comp = (e: LeadBoardEntry) => (e.orders_mtd ? Math.round((e.compliant / e.orders_mtd) * 1000) / 10 : null)
  const pct = (e: LeadBoardEntry) => (e.target ? Math.round((e.leads / e.target) * 1000) / 10 : null)
  const conv = (e: LeadBoardEntry) => (e.leads ? Math.round((e.orders / e.leads) * 1000) / 10 : null)
  const ranked = [...entries].sort((a, b) =>
    tab === 'month'
      ? (pct(b) ?? -1) - (pct(a) ?? -1) || b.leads - a.leads || a.sa.localeCompare(b.sa)
      : tab === 'follow'
        ? b.overdue - a.overdue || (b.oldestOverdue ?? 0) - (a.oldestOverdue ?? 0) || b.stale - a.stale || a.sa.localeCompare(b.sa)
        : (comp(a) ?? 101) - (comp(b) ?? 101) || (a.completeness ?? 101) - (b.completeness ?? 101) || b.untouched - a.untouched || a.sa.localeCompare(b.sa),
  )
  const lineAt = tab === 'month' ? ranked.findIndex(e => (pct(e) ?? -1) < 100) : -1
  const half = Math.ceil(ranked.length / 2)
  const red = (bad: boolean) => (bad ? 'neg' : '')

  const Row = ({ e, i }: { e: LeadBoardEntry; i: number }) => {
    const rank = i + 1
    const p = pct(e)
    const cls = ['lb-row']
    if (tab === 'month' && rank <= 3 && e.leads > 0) cls.push(`lb-top${rank}`)
    else if ((i % half) % 2 === 0) cls.push('lb-band')
    if (tab === 'follow' && i === 0 && e.overdue > 0) cls.push('lb-weak')
    if (active === e.sa) cls.push('lb-mine')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{tab === 'month' && rank <= 3 && e.leads > 0 ? MEDAL[rank - 1] : `#${rank}`}</span>
        <span className="lb-av" style={{ background: tone(e.sa) }}>{e.sa.slice(0, 2).toUpperCase()}</span>
        <span className="lb-name">
          <Link href={e.href} className="mb-link" title={`Show ${e.sa}'s leads`}>{e.sa}</Link>
          {tab === 'month' ? (
            <span className="mb-line">
              <b>Leads</b> {e.leads}{e.target != null ? ` / ${e.target}` : ''} · {e.td} test drive{e.td === 1 ? '' : 's'} · {e.orders} order{e.orders === 1 ? '' : 's'}
              {conv(e) != null ? ` · ${conv(e)}% to order` : ''}{e.lost ? <> · <span className="neg">{e.lost} lost</span></> : null}
            </span>
          ) : tab === 'process' ? (
            <span className="mb-line">
              <b>Lead first</b> <span className={red(e.noLead + e.late > 0)}>{e.compliant} of {e.orders_mtd} orders</span>
              {e.noLead ? <> · <span className="neg">{e.noLead} no lead</span></> : null}{e.late ? <> · <span className="neg">{e.late} keyed in late</span></> : null}
              {' '}· <b>Details</b> <span className={red(e.completeness != null && e.completeness < 80)}>{e.completeness == null ? '—' : `${e.completeness}%`}</span>
              {e.missing ? <> · <span className="neg">{e.missing} missing details</span></> : null}{e.untouched ? <> · <span className="neg">{e.untouched} not updated 7 days</span></> : null}
              {e.loanFirst ? <> · <b>Loan first</b> {e.loanFirst}{e.approvedNoOrder ? <span className="neg"> ({e.approvedNoOrder} approved &gt; 3 days, no order)</span> : null}</> : null}
            </span>
          ) : (
            <span className="mb-line">
              <span className={red(e.overdue > 0)}>{e.overdue} overdue follow-up{e.overdue === 1 ? '' : 's'}</span>
              {e.oldestOverdue != null ? <> · oldest <span className="neg">{e.oldestOverdue} days late</span></> : null}
              {' '}· <span className={red(e.stale > 0)}>{e.stale} new not contacted in 48 h</span>
            </span>
          )}
        </span>
        <span className={`lb-pts${tab === 'month' ? (p != null && p < 100 ? ' lb-below' : '') : tab === 'process' ? (comp(e) != null && comp(e)! < 100 ? ' lb-below' : '') : e.overdue ? ' lb-below' : ''}`}>
          {tab === 'month' ? (p != null ? `${p}%` : <>{e.leads}<small> leads</small></>) : tab === 'process' ? (comp(e) != null ? `${comp(e)}%` : <>—<small> no orders</small></>) : <>{e.overdue}<small> overdue</small></>}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card model-board">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {([['month', 'This month'], ['follow', 'Follow-ups'], ['process', 'Process']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l.toUpperCase()}</button>
          ))}
        </div>
        <span className="lb-title">{tab === 'month' ? `SA leads vs target · ${monthLabel}` : tab === 'follow' ? 'Follow-ups · most overdue first' : `Process · lead-first rule and details · ${monthLabel}`}</span>
      </header>
      <div className="lb-cols">
        {[ranked.slice(0, half), ranked.slice(half)].map((col, ci) => (
          <div key={ci}>
            {col.map((e, j) => {
              const i = ci === 0 ? j : j + half
              return (
                <div key={e.sa}>
                  {i === lineAt ? <div className="lb-bench" role="separator"><span>100% of lead target — below this line is behind</span></div> : null}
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
