'use client'

// Score leaderboard (SSI / NPS) in the same card style as TssBoard: MTD / YTD tabs,
// 🥇🥈🥉 then #4…, initials avatar, "n surveys" under the name, the score on the right.
// Highest score first (ties → more surveys). Scores under the target show red; the
// weakest row (lowest score among those with surveys) is shaded. Advisors viewing their
// own board get their row pinned underneath as "You".
import { useState } from 'react'

export type ScoreEntry = {
  key: string
  name: string
  sub?: string | null
  mtd: { n: number; value: number | null }
  ytd: { n: number; value: number | null }
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (s: string) => {
  const w = s.replace(/\b(BIN|BINTI|A\/L|A\/P|@)\b/gi, ' ').split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase()
}

export default function ScoreBoard({
  title,
  entries,
  target,
  unit = '',
  me,
  defaultTab = 'ytd',
  note,
  benchmark,
}: {
  title: string
  entries: ScoreEntry[]
  target?: number | null
  unit?: string
  me?: string | null
  defaultTab?: 'mtd' | 'ytd'
  note?: string | null
  benchmark?: number | null // YTD only: outlet YTD average, drawn as a dotted line; rows under it show red
}) {
  const [tab, setTab] = useState<'mtd' | 'ytd'>(defaultTab)
  const ranked = [...entries].sort((a, b) => {
    const va = a[tab].value, vb = b[tab].value
    if (va == null || vb == null) return va == null && vb == null ? a.name.localeCompare(b.name) : va == null ? 1 : -1
    return vb - va || b[tab].n - a[tab].n || a.name.localeCompare(b.name)
  })
  const scored = ranked.filter(e => e[tab].value != null)
  const last = scored.length > 1 ? scored[scored.length - 1] : null
  const isWeakest = (e: ScoreEntry) => !!last && e[tab].value === last[tab].value && e[tab].n === last[tab].n
  const rankOf = (i: number) => {
    const e = ranked[i]
    if (e[tab].value == null) return null
    return ranked.findIndex(x => x[tab].value === e[tab].value && x[tab].n === e[tab].n) + 1
  }
  const myIdx = me ? ranked.findIndex(e => e.key.toUpperCase() === me.toUpperCase()) : -1
  const fmt = (v: number | null) => (v == null ? '—' : `${v.toFixed(2)}${unit}`)
  const bench = tab === 'ytd' && benchmark != null ? benchmark : null
  // The benchmark line goes above the first ranked row that scores below the YTD average.
  const lineAt = bench == null ? -1 : ranked.findIndex(e => e[tab].value != null && (e[tab].value as number) < bench)

  const Row = ({ e, i, mine }: { e: ScoreEntry; i: number; mine?: boolean }) => {
    const r = rankOf(i)
    const v = e[tab]
    const below = v.value != null && ((target != null && v.value < target) || (bench != null && v.value < bench))
    const cls = ['lb-row']
    if (!mine && r != null && r <= 3) cls.push(`lb-top${r}`)
    else if (i % 2 === 0) cls.push('lb-band')
    if (!mine && isWeakest(e)) cls.push('lb-weak')
    if (mine) cls.push('lb-mine')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{r == null ? '·' : !mine && r <= 3 ? MEDAL[r - 1] : `#${r}`}</span>
        <span className="lb-av" style={{ background: tone(e.name) }}>{initials(e.name)}</span>
        <span className="lb-name">
          {mine ? 'You' : e.name}
          <span className="lb-id">{v.n} survey{v.n === 1 ? '' : 's'}{e.sub ? ` · ${e.sub}` : ''}</span>
        </span>
        <span className={`lb-pts${below ? ' lb-below' : ''}`}>
          {fmt(v.value)}
          {isWeakest(e) && !mine ? <small className="lb-tag"> weakest</small> : null}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card lb-single">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {(['mtd', 'ytd'] as const).map(k => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">{title}{target != null ? ` · target ${fmt(target)}` : ''}</span>
      </header>
      {note && tab === 'mtd' ? <p className="lb-note">{note}</p> : null}
      <div>
        {ranked.map((e, i) => (
          <div key={e.key}>
            {i === lineAt ? (
              <div className="lb-bench" role="separator">
                <span>YTD average {fmt(bench)} — below this line is falling behind</span>
              </div>
            ) : null}
            <Row e={e} i={i} />
          </div>
        ))}
        {bench != null && lineAt === -1 ? (
          <div className="lb-bench" role="separator"><span>YTD average {fmt(bench)} — everyone is at or above it</span></div>
        ) : null}
      </div>
      {myIdx >= 0 ? (
        <div className="lb-you"><Row e={ranked[myIdx]} i={myIdx} mine /></div>
      ) : null}
    </section>
  )
}
