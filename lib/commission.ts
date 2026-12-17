import 'server-only'
import { supabase } from './supabase'
import { getAdvisors } from './advisors'
import { getModelGroupMap } from './models'
import { groupOf } from './model-defs'
import { getSituation } from './situation'
import { getParkInfo } from './park'
import { tssMatch } from './tss-prices'
import type { CommConfig, CommRate } from './dealer/reference'

// Commission estimate (owner, 16 Dec 2026): "roughly how much an advisor earns if their cars
// register this month". Per car:
//   + base (Comm Rates, by model code; a row with only a Model = fallback for that model group)
//   + accessories (Comm Rates) when the SA ticks "accessories sold"
//   + volume tier bonus per car (Comm Tiers, by the SA's number of cars in the month)
//   + memo incentives / − memo deductions valid on the car's date (uploaded Hiewa memos)
//   + insurance commission the SA keys in (rough RM)
//   − cash buyer (Comm Rules) when there is no loan
//   − no Hiewa insurance (Comm Rules) when the SA keys in no insurance commission
//   − over-discount: (discount − max discount) × Over-Discount Deduct % (Comm Rates)
//   (a car never goes below RM 0). TSS packages are paid separately and shown apart.
// "Certain" = registered this month; "possible" = open orders with a car linked (Sales forecast).

export type CommMemo = {
  id: number; memo_no: string; title: string; valid_from: string; valid_to: string | null
  applies: string; kind: 'incentive' | 'deduction'; rm: number; note: string | null
  file_path: string | null; file_name: string | null; uploaded_by: string | null
}
export type CommInput = { discount: number | null; ins_comm: number | null; accessories: boolean }
export type CommLine = { label: string; rm: number }
export type CommCar = {
  key: string                    // input key: RCO number, else CH:<chassis>
  status: 'registered' | 'possible'
  date: string | null            // reg date (registered) or today (possible)
  rco_no: string | null; chassis: string | null; model_code: string | null; group: string
  customer: string | null; sa: string
  cash: boolean | null           // null = payment type not known yet
  tgt_reg: string | null         // SA's target registration date (cars not registered yet)
  input: CommInput
  lines: CommLine[]              // the breakdown
  total: number
  missingRate: boolean
}
export type CommSa = { sa: string; registered: number; possible: number; certainRm: number; possibleRm: number; tss: number; tssRm: number | null; cars: CommCar[] }
export type CommData = { month: string; config: CommConfig | null; memos: CommMemo[]; sas: CommSa[]; configMissing: boolean }

const up = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()
const n = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

async function all<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await q(a, a + 999)
    if (error || !data) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

export const inputKey = (rco: string | null, chassis: string | null) => (rco ? up(rco) : `CH:${up(chassis)}`)

export function memoFrom(r: { id: number; title: string; due_date: string | null; meta: any; notes: string | null }): CommMemo {
  const m = r.meta ?? {}
  return {
    id: r.id, memo_no: String(m.memo_no ?? ''), title: r.title, valid_from: r.due_date ?? '', valid_to: m.valid_to ?? null,
    applies: String(m.applies ?? 'ALL'), kind: m.kind === 'deduction' ? 'deduction' : 'incentive', rm: Number(m.rm ?? 0), note: r.notes ?? null,
    file_path: m.file_path ?? null, file_name: m.file_name ?? null, uploaded_by: m.uploaded_by ?? null,
  }
}

export async function getCommission(onlySa?: string | null): Promise<CommData> {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const start = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`

  const [cfgRow, memoRows, inputRows, sales, situation, adv, map, tssRows] = await Promise.all([
    supabase.from('records').select('meta').eq('category', 'comm_config').eq('sync_key', 'comm_config').maybeSingle().then(r => r.data),
    all<any>((a, b) => supabase.from('records').select('id,title,due_date,meta,notes').eq('category', 'comm_memo').order('id').range(a, b)),
    all<any>((a, b) => supabase.from('records').select('sync_key,meta').eq('category', 'comm_input').order('id').range(a, b)),
    all<any>((a, b) => supabase.from('dealer_sales').select('chassis_no,rco_no,model_code,customer_name,advisor_name,advisor_code,reg_date,hp_amount,bank_code').gte('reg_date', start).lt('reg_date', next).order('chassis_no').range(a, b)),
    getSituation().catch(() => null),
    getAdvisors(),
    getModelGroupMap(),
    all<any>((a, b) => supabase.from('records').select('amount,meta').eq('category', 'tss').order('id').range(a, b)),
  ])
  const config: CommConfig | null = cfgRow?.meta ? { rates: cfgRow.meta.rates ?? [], tiers: cfgRow.meta.tiers ?? [], rules: cfgRow.meta.rules ?? {} } : null
  const memos = memoRows.map(memoFrom)
  const inputs = new Map<string, CommInput>(inputRows.map(r => [String(r.sync_key).replace(/^comm_input:/, ''), { discount: n(r.meta?.discount), ins_comm: n(r.meta?.ins_comm), accessories: !!r.meta?.accessories }]))

  // Payment type for cars not registered yet (Orders tab › Order type).
  const forecast = situation?.forecastList ?? []
  const pay = new Map<string, string>()
  const tgt = new Map<string, string>()
  const rcos = forecast.map(c => up(c.rco_no))
  for (let i = 0; i < rcos.length; i += 200) {
    const { data } = await supabase.from('order_inputs').select('rco_no,payment_type,tgt_reg_date').in('rco_no', rcos.slice(i, i + 200))
    for (const r of data ?? []) {
      if (r.payment_type) pay.set(up(r.rco_no), String(r.payment_type))
      if (r.tgt_reg_date) tgt.set(up(r.rco_no), String(r.tgt_reg_date))
    }
  }

  const rateOf = (code: string | null, group: string): CommRate | null =>
    config?.rates.find(r => r.model_code && up(r.model_code) === up(code)) ??
    config?.rates.find(r => !r.model_code && r.model_group && r.model_group.toLowerCase() === group.toLowerCase()) ?? null
  const rule = (name: string) => n(config?.rules?.[name]) ?? 0
  const tierBonus = (count: number) => {
    const t = (config?.tiers ?? []).find(t => count >= t.from && (t.to == null || count <= t.to))
    return n(t?.bonus) ?? 0
  }
  const memoLines = (date: string, code: string | null, group: string): CommLine[] =>
    memos
      .filter(mm => mm.valid_from && mm.valid_from <= date && (!mm.valid_to || mm.valid_to >= date))
      .filter(mm => { const a = up(mm.applies); return a === 'ALL' || a === up(code) || a === up(group) })
      .map(mm => ({ label: `Memo ${mm.memo_no || mm.title}`, rm: mm.kind === 'deduction' ? -Math.abs(mm.rm) : Math.abs(mm.rm) }))

  type Raw = Omit<CommCar, 'lines' | 'total' | 'missingRate'>
  const raw: Raw[] = []
  // Parked = another outlet's booking: no commission. Parking = ours at another outlet: commission once Registered.
  const park = await getParkInfo().catch(() => null)
  for (const p of park?.out ?? []) {
    if (p.registered_on?.slice(0, 7) !== month) continue
    sales.push({ chassis_no: p.matched_chassis ?? `PARK:${p.rco_no}`, rco_no: p.rco_no, model_code: p.model_code, customer_name: p.customer_name, advisor_name: p.advisor_name, advisor_code: null, reg_date: p.registered_on, hp_amount: null, bank_code: null })
  }
  for (const s of sales) {
    if (park?.isParkedIn(s.rco_no)) continue
    const sa = adv.short(s.advisor_name, s.advisor_code)
    const key = inputKey(s.rco_no, s.chassis_no)
    raw.push({
      key, status: 'registered', date: s.reg_date, rco_no: s.rco_no ? up(s.rco_no) : null, chassis: up(s.chassis_no), model_code: s.model_code,
      group: groupOf(map, s.model_code), customer: s.customer_name, sa,
      cash: !(Number(s.hp_amount ?? 0) > 0 || !!s.bank_code), tgt_reg: null, input: inputs.get(key) ?? { discount: null, ins_comm: null, accessories: false },
    })
  }
  for (const c of forecast) {
    if (park?.isParkedIn(c.rco_no)) continue
    const key = inputKey(c.rco_no, c.chassis)
    const p = pay.get(up(c.rco_no))
    raw.push({
      key, status: 'possible', date: today, rco_no: up(c.rco_no), chassis: c.chassis, model_code: c.model_code,
      group: groupOf(map, c.model_code), customer: c.customer_name, sa: adv.short(c.advisor_name),
      cash: p ? p === 'cash' : null, tgt_reg: tgt.get(up(c.rco_no)) ?? null, input: inputs.get(key) ?? { discount: null, ins_comm: null, accessories: false },
    })
  }

  const bySa = new Map<string, Raw[]>()
  for (const r of raw) {
    if (!r.sa || r.sa === '—' || r.sa.toUpperCase() === 'OFFICE') continue
    if (onlySa && r.sa !== onlySa) continue
    bySa.set(r.sa, [...(bySa.get(r.sa) ?? []), r])
  }

  // TSS packages this month credited to each SA (Sales team, counted) — paid separately.
  // SA commission per package from Toyota's TSS price list (lib/tss-prices.ts, 1 Nov 2026: e.g. TSS5 Vios RM200,
  // TSS3 Vios RM130); a package not in the list falls back to Comm Rules › TSS package.
  const tssRate = n(config?.rules?.['tss package'])
  const tssBy = new Map<string, number>()
  const tssRmBy = new Map<string, number | null>()
  for (const r of tssRows) {
    const mm = r.meta ?? {}
    if (mm.team !== 'sales' || !mm.counts) continue
    if (!String(mm.count_date ?? mm.or_date ?? '').startsWith(month)) continue
    const sa = String(mm.advisor ?? '')
    tssBy.set(sa, (tssBy.get(sa) ?? 0) + 1)
    const comm = tssMatch(mm.model_code, mm.amount ?? r.amount, mm.valid_from, mm.valid_till)?.comm ?? tssRate
    const cur = tssRmBy.has(sa) ? tssRmBy.get(sa)! : 0
    tssRmBy.set(sa, cur == null || comm == null ? null : cur + comm)
  }

  const sas: CommSa[] = []
  for (const [sa, cars] of bySa) {
    const registered = cars.filter(c => c.status === 'registered').length
    const allCount = cars.length
    const calc = (c: Raw, count: number): CommCar => {
      const rate = rateOf(c.model_code, c.group)
      const lines: CommLine[] = []
      lines.push({ label: 'Base', rm: n(rate?.base) ?? 0 })
      if (c.input.accessories && n(rate?.accessories)) lines.push({ label: 'Accessories', rm: n(rate?.accessories)! })
      const tb = tierBonus(count)
      if (tb) lines.push({ label: `Tier bonus (${count} cars)`, rm: tb })
      lines.push(...memoLines(c.date ?? today, c.model_code, c.group))
      if (c.input.ins_comm && c.input.ins_comm > 0) lines.push({ label: 'Insurance commission', rm: c.input.ins_comm })
      else if (rule('no hiewa insurance')) lines.push({ label: 'No Hiewa insurance', rm: -Math.abs(rule('no hiewa insurance')) })
      if (c.cash === true && rule('cash buyer')) lines.push({ label: 'Cash buyer', rm: -Math.abs(rule('cash buyer')) })
      const maxD = n(rate?.max_discount), pct = n(rate?.over_discount_pct)
      if (c.input.discount != null && maxD != null && pct && c.input.discount > maxD) {
        lines.push({ label: `Over-discount (RM ${Math.round(c.input.discount - maxD)} over)`, rm: -Math.round(((c.input.discount - maxD) * pct) / 100) })
      }
      const total = Math.max(0, Math.round(lines.reduce((s, l) => s + l.rm, 0)))
      return { ...c, lines, total, missingRate: !rate || n(rate.base) == null }
    }
    // Certain = registered cars at the tier for registered count; possible adds cars on the way
    // (tier recalculated as if they all register this month).
    const certainCars = cars.filter(c => c.status === 'registered').map(c => calc(c, registered))
    const ifAll = cars.map(c => calc(c, allCount))
    const certainRm = certainCars.reduce((s, c) => s + c.total, 0)
    const ifAllRm = ifAll.reduce((s, c) => s + c.total, 0)
    const tss = tssBy.get(sa) ?? 0
    sas.push({
      sa, registered, possible: allCount - registered, certainRm, possibleRm: ifAllRm - certainRm, tss, tssRm: tss ? tssRmBy.get(sa) ?? null : 0,
      cars: ifAll.sort((a, b) => (a.status === b.status ? (a.date ?? '').localeCompare(b.date ?? '') : a.status === 'registered' ? -1 : 1)),
    })
  }
  sas.sort((a, b) => b.certainRm + b.possibleRm - (a.certainRm + a.possibleRm) || a.sa.localeCompare(b.sa))
  const configMissing = !config || !config.rates.some(r => n(r.base) != null)
  return { month, config, memos, sas, configMissing }
}
