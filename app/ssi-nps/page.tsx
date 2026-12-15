// 👉 SSI & NPS tab (Cars) — Toyota Sales SSI survey, from the Toyota SSI exports in Drive.
// Rules (lib/ssi.ts): a survey counts in the month the car was REGISTERED; Outlet SSI =
// average Toyota 'SSI Scoring'; SA SSI = average 'SA Scoring'; NPS = % promoters − % detractors.
// Every export is a snapshot: the newest is used, the previous one gives "since last export".
// Advisors see only their own surveys.
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { can } from '@/lib/roles'
import { sameAdvisor } from '@/lib/dealer/data'
import { getAdvisors } from '@/lib/advisors'
import { getSsiData, score, stillFilling, SSI_QUESTIONS, type SsiRow, type Score } from '@/lib/ssi'
import ScoreBoard, { type ScoreEntry } from '@/app/_components/ScoreBoard'
import { dmy } from '@/lib/fmt-date'

export const dynamic = 'force-dynamic'

const MONTH = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-MY', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const f1 = (v: number | null) => (v == null ? '—' : v.toFixed(2)) // 2 decimal places throughout
/** A score cell: negative figures in bold Toyota Red. */
const N = ({ v }: { v: number | null }) => (v != null && v < 0 ? <b className="neg">{f1(v)}</b> : <>{f1(v)}</>)
const TRIVIAL = /^(no|none|nothing|nil|tiada|tak ada|-|\.|n\/a|na|ok|okay|good|everything ok|everything is ok|everything is okay|everything is good|everything good|all good|of)\.?$/i
const delta = (a: number | null, b: number | null) => {
  if (a == null || b == null) return ''
  const d = Math.round((a - b) * 100) / 100
  return d === 0 ? ' (no change)' : ` (${d > 0 ? '+' : ''}${d.toFixed(2)})`
}

export default async function SsiNps({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const { show = 'followup' } = await searchParams
  const seeAll = can.seeAllDealerData(user.role)
  const [data, adv] = await Promise.all([getSsiData(), getAdvisors()])
  const { year, month, targets, snapshots, today } = data
  const mine = (r: SsiRow) => seeAll || sameAdvisor(r.staff_name, user.advisor_name) || sameAdvisor(r.advisor_short, user.advisor_name)
  const rows = data.rows.filter(mine)
  const ytdRows = rows.filter(r => String(r.reg_date ?? '').startsWith(String(year)))
  const mtdRows = ytdRows.filter(r => String(r.reg_date).startsWith(month))
  const ytd = score(ytdRows)
  const mtd = score(mtdRows)
  const filling = stillFilling(month, today)

  const latest = snapshots[snapshots.length - 1] ?? null
  const prev = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null

  // Monthly (registration month)
  const months = [...new Set(ytdRows.map(r => String(r.reg_date).slice(0, 7)))].sort()
  const byMonth = months.map(m => ({
    m,
    s: score(ytdRows.filter(r => String(r.reg_date).startsWith(m))),
    acc: score(ytdRows.filter(r => String(r.reg_date).slice(0, 7) <= m)), // accumulated YTD up to this month
  }))

  // Advisors (Master Reference role "Sales Advisor")
  const isAdvisor = (n: string) => /advisor/i.test(adv.byShort.get(n.toUpperCase())?.role ?? '')
  const advNames = [...new Set(ytdRows.map(r => r.advisor_short ?? r.advisor ?? '—'))].filter(n => isAdvisor(n))
  const advScore = (n: string, rs: SsiRow[]) => score(rs.filter(r => (r.advisor_short ?? r.advisor) === n))
  const entries = (k: 'sa' | 'nps'): ScoreEntry[] =>
    advNames.map(n => {
      const y = advScore(n, ytdRows), m = advScore(n, mtdRows)
      const id = adv.byShort.get(n.toUpperCase())?.toyota_id
      return { key: n, name: n, sub: id ? `SA #${id}` : null, ytd: { n: y.n, value: y[k] }, mtd: { n: m.n, value: m.n ? m[k] : null } }
    })

  // Models
  const models = [...new Set(ytdRows.map(r => r.model_series ?? 'Other'))]
    .map(m => ({ m, s: score(ytdRows.filter(r => (r.model_series ?? 'Other') === m)) }))
    .sort((a, b) => b.s.n - a.s.n)

  // Where points are lost (YTD)
  const qStats = SSI_QUESTIONS.map(q => {
    const vals = ytdRows.map(r => String(r.answers?.[q.key] ?? '').toLowerCase())
    const c = (f: (v: string) => boolean) => vals.filter(f).length
    const yes = c(v => v === 'yes'), part = c(v => v.startsWith('partial')), no = c(v => v === 'no'), na = c(v => v.startsWith('not applicable'))
    const asked = yes + part + no
    const lost = q.weight != null && ytdRows.length ? Math.round(((part * 0.5 + no) * q.weight / ytdRows.length) * 100) / 100 : null
    // Which SA lost the points on this question (partly / no), most first.
    const bySa = new Map<string, { part: number; no: number }>()
    for (const r of ytdRows) {
      const v = String(r.answers?.[q.key] ?? '').toLowerCase()
      if (v !== 'no' && !v.startsWith('partial')) continue
      const n = r.advisor_short ?? r.advisor ?? '—'
      const e = bySa.get(n) ?? { part: 0, no: 0 }
      if (v === 'no') e.no++
      else e.part++
      bySa.set(n, e)
    }
    const sas = [...bySa].sort((a, b) => b[1].no + b[1].part - (a[1].no + a[1].part) || b[1].no - a[1].no)
    return { ...q, yes, part, no, na, pctYes: asked ? Math.round((yes / asked) * 1000) / 10 : null, lost, sas }
  })

  // Follow-up list
  const notYes = (r: SsiRow) => SSI_QUESTIONS.filter(q => { const v = String(r.answers?.[q.key] ?? '').toLowerCase(); return v === 'no' || v.startsWith('partial') })
  const isDet = (r: SsiRow) => r.nps != null && r.nps <= 6
  const isPas = (r: SsiRow) => r.nps != null && r.nps >= 7 && r.nps <= 8
  const lists: [string, string, SsiRow[]][] = [
    ['followup', 'Detractors & passives', ytdRows.filter(r => isDet(r) || isPas(r))],
    ['detractors', 'Detractors (0–6)', ytdRows.filter(isDet)],
    ['lowssi', 'SSI below 100', ytdRows.filter(r => (r.ssi ?? 100) < 100)],
    ['all', `All ${year}`, ytdRows],
  ]
  const listed = (lists.find(l => l[0] === show) ?? lists[0])[2].slice().sort((a, b) => String(b.reg_date).localeCompare(String(a.reg_date)))

  // Boxes 1–3: YTD to last month vs YTD now vs target.
  const curM = months[months.length - 1] ?? month
  const prevM = months.length > 1 ? months[months.length - 2] : null
  const prevAcc = prevM ? score(ytdRows.filter(r => String(r.reg_date).slice(0, 7) <= prevM)) : null
  const SHORT = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-MY', { month: 'short', timeZone: 'UTC' })
  const tk = (label: string, k: 'ssi' | 'sa' | 'nps', target: number | null, foot: string) => {
    const v = ytd[k]
    const below = target != null && v != null && v < target
    const gap = target != null && v != null ? Math.round((v - target) * 100) / 100 : null
    return (
      <div className={`tk${below ? ' tk-below' : ''}`}>
        <p className="tk-l">{label}</p>
        <p className="tk-v"><N v={v} /></p>
        <table className="tk-cmp">
          <tbody>
            {prevAcc ? <tr><td>YTD {SHORT(prevM!)}</td><td>{f1(prevAcc[k])}</td></tr> : null}
            <tr><td><b>YTD {SHORT(curM)}</b></td><td><b>{f1(v)}</b>{prevAcc ? <span className="tk-d">{delta(v, prevAcc[k])}</span> : null}</td></tr>
            <tr><td>Target</td><td>{f1(target)}{gap != null ? <span className={`tk-d${gap < 0 ? ' neg' : ''}`}> ({gap >= 0 ? '+' : ''}{gap.toFixed(2)})</span> : null}</td></tr>
          </tbody>
        </table>
        <p className="tk-s">{foot}</p>
      </div>
    )
  }

  // Detractor SA names per registration month.
  const detractorSAs = (rs: SsiRow[]) => {
    const c = new Map<string, number>()
    for (const r of rs) if (r.nps != null && r.nps <= 6) { const n = r.advisor_short ?? r.advisor ?? '—'; c.set(n, (c.get(n) ?? 0) + 1) }
    return [...c].sort((a, b) => b[1] - a[1]).map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(', ')
  }

  return (
    <div className="tss-page">
      <h1 className="ph">SSI &amp; NPS ⭐</h1>
      <p className="cap">
        Toyota Sales SSI survey — counted in the month the car was registered. Outlet SSI = Toyota SSI Scoring · SA SSI = Toyota SA Scoring ·
        NPS = % promoters (9–10) − % detractors (0–6).
        {latest ? <> Latest export: <b>{latest.exported_at ? dmy(latest.exported_at) : '—'}</b> ({latest.n} surveys).</> : null}
      </p>

      {rows.length === 0 ? (
        <div className="empty">No SSI surveys yet — drop the Toyota SSI export (ToyotaSSI-….xlsx) into the Drive folder and sync.</div>
      ) : (
        <>
          <div className="tss-kpis">
            {tk('Outlet SSI', 'ssi', targets.ssi, `${ytd.n} surveys · Toyota target ${f1(targets.ssi)}`)}
            {tk('SA SSI', 'sa', targets.sa, `average SA Scoring · Toyota target ${f1(targets.sa)}`)}
            {tk('NPS', 'nps', targets.nps, `${ytd.promoters} promoters · ${ytd.passives} passives · ${ytd.detractors} detractors`)}
            <div className={`tk${mtd.nps != null && targets.nps != null && mtd.nps < targets.nps ? ' tk-below' : ''}`}>
              <p className="tk-l">{MONTH(month)} so far{filling ? ' (still filling)' : ''}</p>
              <p className="tk-v">{mtd.n ? `${f1(mtd.ssi)} / ${f1(mtd.nps)}` : '—'}</p>
              <p className="tk-s">SSI / NPS · {mtd.n} surveys{filling ? ' · surveys arrive ~1 week after delivery' : ''}</p>
            </div>
            <div className="tk">
              <p className="tk-l">Since the previous export</p>
              <p className="tk-v">{latest && prev ? `+${latest.n - prev.n}` : '—'}</p>
              <p className="tk-s">
                {latest && prev
                  ? `surveys since ${prev.exported_at ? dmy(prev.exported_at) : '—'} · SSI ${f1(prev.ssi)}→${f1(latest.ssi)}${delta(latest.ssi, prev.ssi)} · NPS ${f1(prev.nps)}→${f1(latest.nps)}${delta(latest.nps, prev.nps)}`
                  : 'Drop the next month-end export in Drive to compare.'}
              </p>
            </div>
          </div>

          <p className="rowlabel">By registration month</p>
          <table className="tbl">
            <thead>
              <tr><th>Month</th><th>Surveys</th><th>Outlet SSI</th><th className="acc">YTD</th><th>SA SSI</th><th className="acc">YTD</th><th>NPS</th><th className="acc">YTD</th><th>Promoters</th><th>Passives</th><th>Detractors</th><th></th></tr>
            </thead>
            <tbody>
              {byMonth.map(({ m, s, acc }) => (
                <tr key={m}>
                  <td data-label="Month"><b>{MONTH(m)}</b></td>
                  <td data-label="Surveys">{s.n}</td>
                  <td data-label="Outlet SSI" style={targets.ssi != null && (s.ssi ?? 0) < targets.ssi ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{f1(s.ssi)}</td>
                  <td data-label="Outlet SSI YTD" className="acc">{f1(acc.ssi)}</td>
                  <td data-label="SA SSI" style={targets.sa != null && (s.sa ?? 0) < targets.sa ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{f1(s.sa)}</td>
                  <td data-label="SA SSI YTD" className="acc">{f1(acc.sa)}</td>
                  <td data-label="NPS" style={targets.nps != null && (s.nps ?? 0) < targets.nps ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}><N v={s.nps} /></td>
                  <td data-label="NPS YTD" className="acc"><N v={acc.nps} /></td>
                  <td data-label="Promoters">{s.promoters}</td>
                  <td data-label="Passives">{s.passives}</td>
                  <td data-label="Detractors">
                    <span style={s.detractors ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{s.detractors}</span>
                    {s.detractors ? <span className="det-sa"> {detractorSAs(ytdRows.filter(r => String(r.reg_date).startsWith(m)))}</span> : null}
                  </td>
                  <td data-label="">{stillFilling(m, today) ? <span className="pill waiting">still filling</span> : null}</td>
                </tr>
              ))}
              <tr>
                <td data-label="Month"><b>YTD</b></td>
                <td data-label="Surveys"><b>{ytd.n}</b></td>
                <td data-label="Outlet SSI"></td>
                <td data-label="Outlet SSI YTD" className="acc"><b>{f1(ytd.ssi)}</b></td>
                <td data-label="SA SSI"></td>
                <td data-label="SA SSI YTD" className="acc"><b>{f1(ytd.sa)}</b></td>
                <td data-label="NPS"></td>
                <td data-label="NPS YTD" className="acc"><b><N v={ytd.nps} /></b></td>
                <td data-label="Promoters"><b>{ytd.promoters}</b></td>
                <td data-label="Passives"><b>{ytd.passives}</b></td>
                <td data-label="Detractors"><b>{ytd.detractors}</b>{ytd.detractors ? <span className="det-sa"> {detractorSAs(ytdRows)}</span> : null}</td>
                <td></td>
              </tr>
            </tbody>
          </table>

          {advNames.length ? (
            <>
              <p className="rowlabel">By advisor — SA SSI and NPS (MTD = {MONTH(month)} registrations{filling ? ', still filling' : ''}) · dotted lines: target and (YTD) outlet average</p>
              <div className="tss-boards">
                <ScoreBoard title="SA SSI" entries={entries('sa')} target={targets.sa} benchmark={ytd.sa} me={seeAll ? null : adv.short(user.advisor_name)} />
                <ScoreBoard title="NPS" entries={entries('nps')} target={targets.nps} benchmark={ytd.nps} me={seeAll ? null : adv.short(user.advisor_name)} />
              </div>
            </>
          ) : null}

          <p className="rowlabel">By model — {year}</p>
          <table className="tbl">
            <thead><tr><th>Model</th><th>Surveys</th><th>Outlet SSI</th><th>SA SSI</th><th>NPS</th><th>Detractors — SA and what the customer said</th></tr></thead>
            <tbody>
              {models.map(({ m, s }) => {
                const det = ytdRows.filter(r => (r.model_series ?? 'Other') === m && r.nps != null && r.nps <= 6)
                return (
                  <tr key={m}>
                    <td data-label="Model"><b>{m}</b></td>
                    <td data-label="Surveys">{s.n}</td>
                    <td data-label="Outlet SSI">{f1(s.ssi)}</td>
                    <td data-label="SA SSI">{f1(s.sa)}</td>
                    <td data-label="NPS" style={targets.nps != null && (s.nps ?? 0) < targets.nps ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}><N v={s.nps} /></td>
                    <td data-label="Detractors">
                      <span style={s.detractors ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{s.detractors}</span>
                      {det.length ? (
                        <ul className="det-list">
                          {det.map(r => {
                            const said = r.comment_en ?? r.comment
                            const misses = notYes(r).map(q => q.key.toUpperCase())
                            return (
                              <li key={r.record_id}>
                                <b>{r.advisor_short ?? r.advisor ?? '—'}</b> · {r.reg_no ?? '—'} · NPS {r.nps}
                                {said && !TRIVIAL.test(said.trim()) ? <> — “{said}”</> : <span className="det-sa"> — no remark{misses.length ? `; lost points on ${misses.join(', ')}` : ''}</span>}
                              </li>
                            )
                          })}
                        </ul>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
              <tr>
                <td data-label="Model"><b>YTD total</b></td>
                <td data-label="Surveys"><b>{ytd.n}</b></td>
                <td data-label="Outlet SSI"><b>{f1(ytd.ssi)}</b></td>
                <td data-label="SA SSI"><b>{f1(ytd.sa)}</b></td>
                <td data-label="NPS" style={targets.nps != null && (ytd.nps ?? 0) < targets.nps ? { color: 'var(--t-red)' } : undefined}><b><N v={ytd.nps} /></b></td>
                <td data-label="Detractors"><b>{ytd.detractors}</b></td>
              </tr>
            </tbody>
          </table>

          <p className="rowlabel">Where we lose SSI points — {year} (weight = share of the 100-point SSI score)</p>
          <table className="tbl">
            <thead><tr><th>Question</th><th>Weight</th><th>Yes</th><th>Partly</th><th>No</th><th>N/A</th><th>% Yes</th><th>Avg points lost</th><th>SAs who lost points (no / partly)</th></tr></thead>
            <tbody>
              {qStats.map(q => (
                <tr key={q.key}>
                  <td data-label="Question"><b>{q.key.toUpperCase()}</b> {q.label}</td>
                  <td data-label="Weight">{q.weight ?? '—'}</td>
                  <td data-label="Yes">{q.yes}</td>
                  <td data-label="Partly" style={q.part ? { color: 'var(--t-red)' } : undefined}>{q.part}</td>
                  <td data-label="No" style={q.no ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{q.no}</td>
                  <td data-label="N/A">{q.na}</td>
                  <td data-label="% Yes">{q.pctYes == null ? '—' : `${q.pctYes}%`}</td>
                  <td data-label="Avg points lost">{q.lost == null ? '—' : q.lost.toFixed(2)}</td>
                  <td data-label="SAs who lost points" className="det-sa">
                    {q.sas.length
                      ? q.sas.map(([n, c], i) => (
                          <span key={n}>
                            {i ? ', ' : ''}
                            <b>{n}</b> {c.no ? <span className="neg">{c.no} no</span> : null}{c.no && c.part ? ' / ' : ''}{c.part ? `${c.part} partly` : ''}
                          </span>
                        ))
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="rowlabel">Customers to follow up — {year}</p>
          <p className="cap" style={{ marginTop: -4 }}>
            {lists.map(([k, label, rs], i) => (
              <span key={k}>
                {i ? ' · ' : ''}
                {show === k || (!lists.some(l => l[0] === show) && i === 0) ? <b>{label} ({rs.length})</b> : <Link href={`/ssi-nps?show=${k}`}>{label} ({rs.length})</Link>}
              </span>
            ))}
          </p>
          {listed.length === 0 ? (
            <div className="empty">Nobody here. 🎉</div>
          ) : (
            <table className="tbl">
              <thead>
                <tr><th>Registered</th><th>Surveyed</th><th>Reg no.</th><th>Model</th><th>SA</th><th>Customer</th><th>NPS</th><th>SSI</th><th>SA score</th><th>Not "Yes" on</th><th>Comment</th></tr>
              </thead>
              <tbody>
                {listed.map(r => {
                  const misses = notYes(r)
                  return (
                    <tr key={r.record_id}>
                      <td data-label="Registered">{r.reg_date ? dmy(r.reg_date) : '—'}</td>
                      <td data-label="Surveyed">{r.recorded_at ? dmy(r.recorded_at) : '—'}</td>
                      <td data-label="Reg no."><b>{r.reg_no ?? '—'}</b></td>
                      <td data-label="Model">{r.model_series ?? '—'}</td>
                      <td data-label="SA">{r.advisor_short ?? r.advisor ?? '—'}</td>
                      <td data-label="Customer">{r.customer ?? '—'}</td>
                      <td data-label="NPS" style={isDet(r) ? { color: 'var(--t-red)', fontWeight: 700 } : undefined}>{r.nps ?? '—'}</td>
                      <td data-label="SSI" style={(r.ssi ?? 100) < 100 ? { color: 'var(--t-red)' } : undefined}>{f1(r.ssi)}</td>
                      <td data-label="SA score" style={(r.sa ?? 100) < 100 ? { color: 'var(--t-red)' } : undefined}>{f1(r.sa)}</td>
                      <td data-label='Not "Yes" on'>{misses.length ? misses.map(q => `${q.key.toUpperCase()} ${String(r.answers?.[q.key]).toLowerCase().startsWith('partial') ? '(partly)' : '(no)'}`).join(', ') : '—'}</td>
                      <td data-label="Comment">{r.comment_en ?? r.comment ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}
