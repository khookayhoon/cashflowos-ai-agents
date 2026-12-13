'use client'

// Sales-units leaderboard on the advisor Dashboard: YTD / MTD tabs, top 10 in two
// columns (🥇🥈🥉 then #4–#10), initials avatar, Toyota ID, units — and the viewer's
// own row pinned underneath ("You") with their rank, even if they're outside the top 10.
import { useState } from 'react'

export type BoardEntry = { short: string; full: string | null; id: string | null; ytd: number; mtd: number }

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#A8553D', '#6B6457', '#4E7A57', '#C0603F'] // clay, stone, green, rust

const initials = (e: BoardEntry) => {
  const words = (e.full || e.short).replace(/\b(BIN|BINTI|A\/L|A\/P|@)\b/gi, ' ').split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || e.short.slice(0, 2).toUpperCase()
}
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]

export default function SalesLeaderboard({ entries, me }: { entries: BoardEntry[]; me: string }) {
  const [tab, setTab] = useState<'ytd' | 'mtd'>('ytd')
  const ranked = [...entries].sort((a, b) => b[tab] - a[tab] || a.short.localeCompare(b.short))
  // Shared rank for ties (1, 2, 2, 4 …).
  const rankOf = (i: number) => ranked.findIndex(e => e[tab] === ranked[i][tab]) + 1
  const top = ranked.slice(0, 10)
  const myIdx = ranked.findIndex(e => e.short.toUpperCase() === me.toUpperCase())
  const meEntry = myIdx >= 0 ? ranked[myIdx] : null

  const Row = ({ e, i, mine }: { e: BoardEntry; i: number; mine?: boolean }) => {
    const r = rankOf(i)
    return (
      <div className={`lb-row${r <= 3 && !mine ? ` lb-top${r}` : ''}${(i % 5) % 2 === 0 ? ' lb-band' : ''}${mine ? ' lb-mine' : ''}`}>
        <span className="lb-rank">{!mine && r <= 3 ? MEDAL[r - 1] : `#${r}`}</span>
        <span className="lb-av" style={{ background: tone(e.short) }}>{initials(e)}</span>
        <span className="lb-name">{mine ? 'You' : e.short}{e.id ? <span className="lb-id">SA #{e.id}</span> : null}</span>
        <span className="lb-pts">{e[tab]}<small> units</small></span>
      </div>
    )
  }

  return (
    <section className="lb-card">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {(['ytd', 'mtd'] as const).map(t => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {t.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">Sales units · Top 10</span>
      </header>
      <div className="lb-cols">
        <div>{top.slice(0, 5).map((e, i) => <Row key={e.short} e={e} i={i} />)}</div>
        <div>{top.slice(5, 10).map((e, i) => <Row key={e.short} e={e} i={i + 5} />)}</div>
      </div>
      {meEntry ? (
        <div className="lb-you"><Row e={meEntry} i={myIdx} mine /></div>
      ) : null}
    </section>
  )
}
