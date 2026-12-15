'use client'

// TSS leaderboard card (same look as SalesLeaderboard): MTD / YTD tabs, two columns,
// 🥇🥈🥉 then #4…, initials avatar, "TSS / cars" under the name, TSS ratio on the right.
// Ranked by ratio (ties → more TSS) or, with sortBy='count', by most TSS. Ratios under the target show red; the weakest
// ranked row is shaded. Rows with no cars in the period sit at the bottom with "—".
// An advisor viewing their own board gets their row pinned underneath as "You".
import { useState } from 'react'

export type TssBoardEntry = {
  key: string
  name: string
  sub?: string | null // e.g. "SA #11000560" or "OAP 285"
  avatar?: string     // initials; defaults to the name's
  mtd: { tss: number; cars: number }
  ytd: { tss: number; cars: number }
}

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E'] // Toyota: black, dark grey, mid grey, red
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (s: string) => {
  const w = s.replace(/\b(BIN|BINTI|A\/L|A\/P|@)\b/gi, ' ').split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase()
}
const ratio = (v: { tss: number; cars: number }) => (v.cars > 0 ? v.tss / v.cars : null)
const pctText = (r: number | null) => (r == null ? '—' : `${Math.round(r * 1000) / 10}%`)

export default function TssBoard({
  title,
  entries,
  target,
  me,
  defaultTab = 'ytd',
  sortBy = 'ratio',
  columns = 2,
}: {
  title: string
  entries: TssBoardEntry[]
  target: number // %, e.g. 15
  me?: string | null
  defaultTab?: 'mtd' | 'ytd'
  sortBy?: 'ratio' | 'count' // ratio = best TSS ratio first; count = most TSS first
  columns?: 1 | 2
}) {
  const [tab, setTab] = useState<'mtd' | 'ytd'>(defaultTab)
  const t = target / 100
  const byRatio = (a: TssBoardEntry, b: TssBoardEntry) => {
    const ra = ratio(a[tab]), rb = ratio(b[tab])
    if (ra == null || rb == null) return ra == null && rb == null ? b[tab].tss - a[tab].tss : ra == null ? 1 : -1
    // Same ratio: more TSS first, then fewer cars (0% on 1 car ranks above 0% on 3 cars).
    return rb - ra || b[tab].tss - a[tab].tss || a[tab].cars - b[tab].cars || a.name.localeCompare(b.name)
  }
  const byCount = (a: TssBoardEntry, b: TssBoardEntry) => {
    if (!a[tab].cars !== !b[tab].cars && !a[tab].tss && !b[tab].tss) return a[tab].cars ? -1 : 1
    // Same TSS count: better ratio first (fewer cars).
    return b[tab].tss - a[tab].tss || (ratio(b[tab]) ?? -1) - (ratio(a[tab]) ?? -1) || a.name.localeCompare(b.name)
  }
  const ranked = [...entries].sort(sortBy === 'count' ? byCount : byRatio)
  const active = ranked.filter(e => e[tab].cars > 0 || e[tab].tss > 0)
  // Weakest = the last ranked row that sold cars; everyone tied with it is marked too.
  const withCars = ranked.filter(e => e[tab].cars > 0)
  const last = withCars.length > 1 ? withCars[withCars.length - 1] : null
  const same = (a: TssBoardEntry, b: TssBoardEntry) => a[tab].tss === b[tab].tss && a[tab].cars === b[tab].cars
  const isWeakest = (e: TssBoardEntry) => !!last && e[tab].cars > 0 && same(e, last)
  const rankOf = (i: number) => {
    const e = ranked[i]
    if (!active.includes(e)) return null
    return ranked.findIndex(x => (sortBy === 'count' ? x[tab].tss === e[tab].tss && ratio(x[tab]) === ratio(e[tab]) : same(x, e))) + 1
  }
  const half = columns === 1 ? ranked.length : Math.ceil(ranked.length / 2)
  const myIdx = me ? ranked.findIndex(e => e.key.toUpperCase() === me.toUpperCase()) : -1

  const Row = ({ e, i, mine }: { e: TssBoardEntry; i: number; mine?: boolean }) => {
    const r = rankOf(i)
    const v = e[tab]
    const rt = ratio(v)
    const below = rt != null && rt < t
    const cls = ['lb-row']
    if (!mine && r != null && r <= 3) cls.push(`lb-top${r}`)
    else if ((i % half) % 2 === 0) cls.push('lb-band')
    if (!mine && isWeakest(e)) cls.push('lb-weak')
    if (mine) cls.push('lb-mine')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{r == null ? '·' : !mine && r <= 3 ? MEDAL[r - 1] : `#${r}`}</span>
        <span className="lb-av" style={{ background: tone(e.name) }}>{e.avatar ?? initials(e.name)}</span>
        <span className="lb-name">
          {mine ? 'You' : e.name}
          <span className="lb-id">
            {sortBy === 'count' ? `${pctText(rt)} of ${v.cars} cars` : `${v.tss} TSS / ${v.cars} cars`}
            {e.sub ? ` · ${e.sub}` : ''}
          </span>
        </span>
        <span className={`lb-pts${sortBy === 'ratio' && below ? ' lb-below' : ''}`}>
          {sortBy === 'count' ? <>{v.tss}<small> TSS</small></> : pctText(rt)}
          {isWeakest(e) && !mine ? <small className="lb-tag"> weakest</small> : null}
        </span>
      </div>
    )
  }

  return (
    <section className={`lb-card${columns === 1 ? ' lb-single' : ''}`}>
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {(['mtd', 'ytd'] as const).map(k => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">{title}{sortBy === 'ratio' ? ` · target ${target}%` : ''}</span>
      </header>
      {columns === 1 ? (
        <div>{ranked.map((e, i) => <Row key={e.key} e={e} i={i} />)}</div>
      ) : (
        <div className="lb-cols">
          <div>{ranked.slice(0, half).map((e, i) => <Row key={e.key} e={e} i={i} />)}</div>
          <div>{ranked.slice(half).map((e, i) => <Row key={e.key} e={e} i={i + half} />)}</div>
        </div>
      )}
      {myIdx >= 0 ? (
        <div className="lb-you"><Row e={ranked[myIdx]} i={myIdx} mine /></div>
      ) : null}
    </section>
  )
}
