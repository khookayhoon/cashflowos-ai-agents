import { requireUser } from '@/lib/auth'
import { getSheetTargets, nowMY } from '@/lib/kpi'
import { MONTHS } from '@/lib/kpi-defs'
import { getAdvisors } from '@/lib/advisors'
import { supabase } from '@/lib/supabase'
import { unknownModelCodes } from '@/lib/models'
import { dmy, dmyTime } from '@/lib/fmt-date'
import { getRecords } from '@/lib/records'
import { getLeadTargets, isMyLead, createdMonthMY } from '@/lib/leads'
import LeadTargetInput from '@/app/_components/LeadTargetInput'

export const dynamic = 'force-dynamic'

// Targets & Reference — a READ-ONLY view of what KKH OS read from the two Google
// Sheets in the Drive folder ("Master Reference" and "Targets & Commitments").
// To change anything, edit the sheet; the next sync (daily or "Sync now") picks it up.
const n = (v: unknown) => (v == null || v === '' ? '—' : Number(v).toLocaleString('en-MY'))

export default async function TargetsPage() {
  await requireUser(['owner', 'manager'])
  const { year, month } = nowMY()
  const ym = `${year}-${String(month).padStart(2, '0')}`
  const [leadTargets, records] = await Promise.all([getLeadTargets(year, month), getRecords()])
  const [t, adv, { data: models }, unknown, { data: lastRun }] = await Promise.all([
    getSheetTargets(year),
    getAdvisors(),
    supabase.from('model_codes').select('*').order('dashboard_group').order('model_code'),
    unknownModelCodes(),
    supabase.from('sync_runs').select('started_at,ok').eq('ok', true).order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const folder = process.env.DRIVE_FOLDER_ID?.trim()
  const outletBy = new Map(t.outlet.map(r => [r.month, r]))
  const saShorts = [...new Set(t.sa.map(r => r.short_name))]
  const saCell = (short: string, m: number) => t.sa.find(r => r.short_name === short && r.month === m)?.sales_target
  const lastSync = lastRun?.started_at ? dmyTime(lastRun.started_at) : null

  return (
    <>
      <h1 className="ph">Targets &amp; Reference 🎯</h1>
      <p className="cap">
        Read from your Google Sheets <b>Master Reference</b> and <b>Targets &amp; Commitments</b>
        {folder ? <> (<a href={`https://drive.google.com/drive/folders/${folder}`} target="_blank" rel="noreferrer">open the Drive folder</a>)</> : null}.
        To change a target, an advisor or a model code, edit the sheet — KKH OS picks it up on the next sync{lastSync ? ` (last: ${lastSync})` : ''}.
      </p>

      <section className="abox">
        <header className="abox-h"><h2>Lead targets — {MONTHS[month - 1]} {year}</h2></header>
        <div className="abox-b flush tgt-wrap">
          <p className="cap" style={{ margin: '10px 14px' }}>
            How many new leads each advisor should key in this month. Set here (not in the sheet) — type a number and press Enter. Advisors see it on their Dashboard.
          </p>
          <table className="tbl">
            <thead><tr><th>Advisor</th><th>Lead target</th><th>Keyed in so far</th></tr></thead>
            <tbody>
              {adv.list.filter(a => a.active && a.short_name.toUpperCase() !== 'OFFICE' && !/house/i.test(a.role ?? '')).map(a => {
                const target = leadTargets.get(a.short_name.toUpperCase()) ?? null
                const done = records.filter(r => isMyLead(r, a.short_name) && createdMonthMY(r) === ym).length
                return (
                  <tr key={a.short_name}>
                    <td data-label="Advisor"><b>{a.short_name}</b></td>
                    <td data-label="Lead target"><LeadTargetInput shortName={a.short_name} year={year} month={month} value={target} /></td>
                    <td data-label="Keyed in so far" className={target != null && done < target ? 'pct-behind' : undefined}>{done}{target != null ? ` / ${target}` : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>Outlet — {year} monthly targets</h2></header>
        <div className="abox-b flush tgt-wrap">
          <p className="cap" style={{ margin: '10px 14px' }}>
            Targets only — actual sales and orders are tracked on the Sales and Orders tabs. Sheet: <b>Targets &amp; Commitments › Outlet</b>, columns <b>Toyota Sales</b> · <b>Hiewa Sales</b> · <b>Toyota Order</b> · <b>Hiewa Order</b>.
          </p>
          <table className="tbl">
            <thead><tr><th>Month</th><th>Toyota Sales Target</th><th>Hiewa Sales Target</th><th>Toyota Order Target</th><th>Hiewa Order Target</th><th>TSS</th><th>SSI Outlet</th><th>SSI SA</th><th>NPS</th><th>1st Y</th><th>Sub Y</th></tr></thead>
            <tbody>
              {MONTHS.map((name, i) => {
                const r: any = outletBy.get(i + 1)
                return (
                  <tr key={name} className={i + 1 === month ? 'cur' : ''}>
                    <td data-label="Month"><b>{name}</b></td>
                    <td data-label="Toyota Sales Target">{n(r?.toyota_sales)}</td>
                    <td data-label="Hiewa Sales Target">{n(r?.sales)}</td>
                    <td data-label="Toyota Order Target">{n(r?.toyota_orders)}</td>
                    <td data-label="Hiewa Order Target">{n(r?.orders)}</td>
                    <td data-label="TSS">{n(r?.tss)}</td><td data-label="SSI Outlet">{n(r?.ssi_outlet)}</td><td data-label="SSI SA">{n(r?.ssi_sa)}</td>
                    <td data-label="NPS">{n(r?.nps)}</td><td data-label="1st Y">{n(r?.ins_1st)}</td><td data-label="Sub Y">{n(r?.ins_sub)}</td>
                  </tr>
                )
              })}
              {(() => {
                const sum = (k: string) => { const v = t.outlet.map((r: any) => r[k]).filter((x: any) => x != null); return v.length ? v.reduce((s: number, x: any) => s + Number(x), 0) : null }
                return <tr className="total"><td><b>Year</b></td><td><b>{n(sum('toyota_sales'))}</b></td><td><b>{n(sum('sales'))}</b></td><td><b>{n(sum('toyota_orders'))}</b></td><td><b>{n(sum('orders'))}</b></td><td colSpan={6} /></tr>
              })()}
            </tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>OAP — {year} plan by model</h2><span className="abox-count">total {n(t.oap.reduce((s, r) => s + Number(r.oap || 0), 0))}</span></header>
        <div className="abox-b flush">
          <table className="tbl">
            <thead><tr><th>Model</th><th>Dashboard group</th><th>OAP</th><th>RAP</th></tr></thead>
            <tbody>{t.oap.map(r => <tr key={r.model}><td data-label="Model">{r.model}</td><td data-label="Group">{r.model_group}</td><td data-label="OAP">{n(r.oap)}</td><td data-label="RAP">{n(r.rap)}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>Advisor sales commitments — {year}</h2></header>
        <div className="abox-b flush tgt-wrap">
          <table className="tbl">
            <thead><tr><th>Advisor</th>{MONTHS.map(m => <th key={m}>{m}</th>)}<th>Year</th></tr></thead>
            <tbody>
              {saShorts.map(s => (
                <tr key={s}>
                  <td data-label="Advisor"><b>{s}</b></td>
                  {MONTHS.map((m, i) => <td key={m} data-label={m}>{n(saCell(s, i + 1))}</td>)}
                  <td data-label="Year"><b>{n(t.sa.filter(r => r.short_name === s).reduce((x, r) => x + Number(r.sales_target || 0), 0))}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>Advisors (Master Reference)</h2><span className="abox-count">{adv.list.filter(a => a.active).length} active</span></header>
        <div className="abox-b flush">
          <table className="tbl">
            <thead><tr><th>Short name</th><th>Full name</th><th>Toyota ID</th><th>Role</th><th>Productivity target</th><th>Status</th></tr></thead>
            <tbody>
              {[...adv.list].sort((a, b) => Number(b.active) - Number(a.active) || a.short_name.localeCompare(b.short_name)).map(a => (
                <tr key={a.short_name} className={a.active ? '' : 'others'}>
                  <td data-label="Short name"><b>{a.short_name}</b></td><td data-label="Full name">{a.full_name ?? '—'}</td>
                  <td data-label="Toyota ID">{a.toyota_id ?? '—'}</td><td data-label="Role">{a.role ?? '—'}</td>
                  <td data-label="Productivity">{n(a.productivity_target)}</td>
                  <td data-label="Status"><span className={`pill ${a.active ? 'st-active' : 'st-disabled'}`}>{a.active ? 'active' : 'former'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="abox">
        <header className="abox-h"><h2>Model codes (Master Reference)</h2><span className="abox-count">{(models ?? []).length}</span></header>
        <div className="abox-b flush">
          {unknown.length ? (
            <div className="banner warn" style={{ margin: 12 }}>
              ⚠️ Not in the sheet (counted as Unknown): {unknown.map(u => `${u.code} (${u.n})`).join(', ')}. Add them to the Models tab.
            </div>
          ) : null}
          <table className="tbl">
            <thead><tr><th>Model code</th><th>Model</th><th>Variant</th><th>Dashboard group</th><th>Status</th></tr></thead>
            <tbody>
              {(models ?? []).map((m: any) => (
                <tr key={m.model_code}>
                  <td data-label="Model code"><code>{m.model_code}</code></td><td data-label="Model">{m.model ?? '—'}</td>
                  <td data-label="Variant">{m.variant ?? '—'}</td><td data-label="Group"><b>{m.dashboard_group}</b></td><td data-label="Status">{m.status ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
