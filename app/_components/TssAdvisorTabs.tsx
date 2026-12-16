'use client'

// TSS › one advisor board with RATIO · COUNT · CHANCES (owner, 16 Dec 2026).
// RATIO / COUNT reuse the TSS leaderboard (with its own MTD / YTD tabs); CHANCES ranks SAs by open
// TSS chances — cars registered in the last month with no TSS yet (before the 1st service).
import { useState } from 'react'
import TssBoard, { type TssBoardEntry } from './TssBoard'

export default function TssAdvisorTabs({ entries, target, me, chances }: {
  entries: TssBoardEntry[]; target: number; me: string | null
  chances: { sa: string; n: number; soonest: number | null }[]
}) {
  const [tab, setTab] = useState<'ratio' | 'count' | 'chances'>('ratio')
  return (
    <div>
      <div className="lb-tabs tss-advtabs" role="tablist">
        {([['ratio', 'Ratio'], ['count', 'Count'], ['chances', 'Chances']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l.toUpperCase()}</button>
        ))}
      </div>
      {tab === 'ratio' ? <TssBoard title="Best TSS ratio" target={target} me={me} entries={entries} /> : null}
      {tab === 'count' ? <TssBoard title="Most TSS sold" target={target} sortBy="count" me={me} entries={entries} /> : null}
      {tab === 'chances' ? (
        <section className="lb-card model-board">
          <header className="lb-head">
            <div className="lb-tabs"><span className="on lb-tab-static">CHANCES</span></div>
            <span className="lb-title">Open TSS chances · cars registered in the last month without TSS</span>
          </header>
          {chances.length === 0 ? <p className="lb-note">No open chances — every car registered in the last month has TSS. 👍</p> : (
            <div className="lb-cols">
              {[chances.slice(0, Math.ceil(chances.length / 2)), chances.slice(Math.ceil(chances.length / 2))].map((col, ci) => (
                <div key={ci}>
                  {col.map((c, j) => (
                    <div key={c.sa} className={`lb-row${me === c.sa ? ' lb-mine' : (j % 2 === 0 ? ' lb-band' : '')}`}>
                      <span className="lb-rank">#{ci === 0 ? j + 1 : j + 1 + Math.ceil(chances.length / 2)}</span>
                      <span className="lb-av" style={{ background: '#3A3A3A' }}>{c.sa.slice(0, 2).toUpperCase()}</span>
                      <span className="lb-name">{c.sa}<span className="mb-line">{c.n} car{c.n === 1 ? '' : 's'} without TSS{c.soonest != null ? <> · <span className={c.soonest <= 7 ? 'neg' : ''}>next window closes in {c.soonest} day{c.soonest === 1 ? '' : 's'}</span></> : null}</span></span>
                      <span className={`lb-pts${c.n ? ' lb-below' : ''}`}>{c.n}<small> open</small></span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}
