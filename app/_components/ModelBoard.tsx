'use client'

// Dashboard "By model" as a leaderboard card (same look as the TSS boards): OAP / RAP tabs,
// 🥇🥈🥉 then #4…, model avatar, the detail line (sold / plan · MTD · orders · stock · TSS)
// under the name, and % of plan on the right. Ranked by % of plan; under 100% shows red;
// the weakest row is shaded. RAP (Toyota's revised plan) = OAP until Toyota revises it.
import { useState } from 'react'
import Link from 'next/link'
import type { ModelRow } from '@/lib/models'

type TssByGroup = Record<string, { tss: number; tssMtd: number }>
export type ModelMonthTargets = Record<string, { sales: number | null; orders: number | null }>

// Stock tags (from lib/models.ts modelSupply):
//   SHORT  — bookings waiting for a car outnumber free stock + this month's incoming allocation (≥ 3 short)
//   AGING  — free cars that arrived more than 90 days ago
type Supply = { waiting: number; free: number; incoming: number; short: number; codes: { code: string; waiting: number; free: number; incoming: number; short: number }[]; aged: number; oldestFree: string | null }
const dmy = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const short = (code: string) => code.split('-')[0]

const MEDAL = ['🥇', '🥈', '🥉']
const TONES = ['#101010', '#3A3A3A', '#808080', '#EB0A1E']
const tone = (s: string) => TONES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length]
const initials = (s: string) => {
  const w = s.split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase()
}

export default function ModelBoard({ rows, tss, tssTarget = 15, rap, monthTargets, monthLabel, supply, slowest }: { rows: ModelRow[]; tss?: TssByGroup | null; tssTarget?: number; rap?: Record<string, number> | null; monthTargets?: ModelMonthTargets | null; monthLabel?: string; supply?: Record<string, Supply> | null; slowest?: Record<string, { code: string; days: number | null; ffs: number }> | null }) {
  const [tab, setTab] = useState<'oap' | 'rap'>('oap')
  const planOf = (r: ModelRow) => (tab === 'rap' ? rap?.[r.group] ?? r.oap : r.oap)
  const pct = (r: ModelRow) => { const p = planOf(r); return p ? Math.round((r.salesYtd / p) * 1000) / 10 : null }
  const list = rows.filter(r => r.salesYtd || r.oap || r.stock || r.ordersOutstanding)
  const ranked = [...list].sort((a, b) => (pct(b) ?? -1) - (pct(a) ?? -1) || b.salesYtd - a.salesYtd)
  const withPlan = ranked.filter(r => pct(r) != null)
  const weakest = withPlan.length > 1 ? withPlan[withPlan.length - 1] : null
  const half = Math.ceil(ranked.length / 2)
  const sum = (f: (r: ModelRow) => number) => list.reduce((s, r) => s + f(r), 0)
  const planTotal = sum(r => planOf(r) ?? 0)
  const totalPct = planTotal ? Math.round((sum(r => r.salesYtd) / planTotal) * 1000) / 10 : null
  const tssTotal = Object.values(tss ?? {}).reduce((s, v) => s + v.tss, 0)

  const Row = ({ r, i }: { r: ModelRow; i: number }) => {
    const p = pct(r)
    const rank = p == null ? null : ranked.findIndex(x => pct(x) === p && x.salesYtd === r.salesYtd) + 1
    const t = tss?.[r.group]?.tss ?? 0
    const mt = monthTargets?.[r.group]
    const sp = supply?.[r.group]
    const tp = r.salesYtd ? Math.round((t / r.salesYtd) * 1000) / 10 : null
    const cls = ['lb-row']
    if (rank != null && rank <= 3) cls.push(`lb-top${rank}`)
    else if ((i % half) % 2 === 0) cls.push('lb-band')
    if (weakest === r) cls.push('lb-weak')
    return (
      <div className={cls.join(' ')}>
        <span className="lb-rank">{rank == null ? '·' : rank <= 3 ? MEDAL[rank - 1] : `#${rank}`}</span>
        <span className="lb-av" style={{ background: tone(r.group) }}>{initials(r.group)}</span>
        <span className="lb-name">
          <Link href={`/sales?model=${encodeURIComponent(r.group)}`} className="mb-link">{r.group}</Link>
          {sp && sp.short >= 3 ? <span className="mb-tag short">short ≈{sp.short}: {sp.waiting} waiting · {sp.free} free + {sp.incoming} incoming</span> : null}
          {sp && sp.aged > 0 ? <span className="mb-tag slow">aging: {sp.aged} free &gt; 90 days{sp.oldestFree ? ` · oldest ${dmy(sp.oldestFree)}` : ''}</span> : null}
          {(() => { const v = slowest?.[r.group]; return v && (v.days == null || v.days > 60) ? <span className="mb-tag slow">slowest: {v.code} {v.days == null ? 'no sales' : v.days > 180 ? '180+ days' : `${v.days} days`} to clear ({v.ffs} free)</span> : null })()}
          <span className="mb-line">
            <b>Sales</b> {r.salesYtd} / {planOf(r) ?? '—'} · MTD {r.salesMtd}{mt?.sales != null ? <> / <span className={r.salesMtd < mt.sales ? 'neg' : ''}>{mt.sales}</span></> : null}
            {tss ? <> · TSS {t} (<span className={tp != null && tp < tssTarget ? 'neg' : ''}>{tp == null ? '—' : `${tp}%`}</span>)</> : null}
          </span>
          <span className="mb-line">
            <b>Pipeline</b> orders {r.ordersOutstanding} out · {r.ordersMtd} MTD{mt?.orders != null ? <> / <span className={r.ordersMtd < mt.orders ? 'neg' : ''}>{mt.orders}</span> target</> : null} · stock {r.stock} ({r.freeStock} free)
          </span>
          {sp && sp.short >= 3 ? (
            <span className="mb-line mb-codes">
              <b>Short by code</b> {sp.codes.filter(c => c.short > 0).map(c => `${short(c.code)} ${c.short} (${c.waiting} waiting · ${c.free} free + ${c.incoming} in)`).join(' · ')}
            </span>
          ) : null}
        </span>
        <span className={`lb-pts${p != null && p < 100 ? ' lb-below' : ''}`}>
          {p == null ? '—' : `${p}%`}
          {weakest === r ? <small className="lb-tag"> weakest</small> : null}
        </span>
      </div>
    )
  }

  return (
    <section className="lb-card model-board">
      <header className="lb-head">
        <div className="lb-tabs" role="tablist">
          {(['oap', 'rap'] as const).map(k => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {k.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="lb-title">
          Sales YTD vs {tab.toUpperCase()} {planTotal || '—'}{tab === 'rap' && !rap ? ' (= OAP — not revised by Toyota)' : ''}{monthLabel ? ` · MTD = ${monthLabel}` : ''}
        </span>
      </header>
      <div className="lb-cols">
        <div>{ranked.slice(0, half).map((r, i) => <Row key={r.group} r={r} i={i} />)}</div>
        <div>{ranked.slice(half).map((r, i) => <Row key={r.group} r={r} i={i + half} />)}</div>
      </div>
      <div className="lb-total">
        <b>Total</b>
        <span>
          {sum(r => r.salesYtd)} / {planTotal || '—'} · MTD {sum(r => r.salesMtd)} · orders {sum(r => r.ordersOutstanding)} out, {sum(r => r.ordersMtd)} MTD{monthTargets ? ` / ${Object.values(monthTargets).reduce((a, v) => a + (v.orders ?? 0), 0)} target` : ''} · stock {sum(r => r.stock)} ({sum(r => r.freeStock)} free)
          {tss ? <> · TSS {tssTotal} ({sum(r => r.salesYtd) ? `${Math.round((tssTotal / sum(r => r.salesYtd)) * 1000) / 10}%` : '—'})</> : null}
        </span>
        <b className={totalPct != null && totalPct < 100 ? 'neg' : ''}>{totalPct == null ? '—' : `${totalPct}%`}</b>
      </div>
    </section>
  )
}
