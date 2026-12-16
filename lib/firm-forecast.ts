// Firm forecast for the month (owner, 16 Dec 2026): a car on the way counts as firm when
//   • the Owner / Manager set its Status to "Registered" on the Orders tab, or
//   • the SA keyed a target registration date in this month, or
//   • the Owner / Manager set its Status to "Tagged" — unless its target reg date is a later month.
// Only open bookings that are not yet in the sales export count (sold cars are already "registered").
import { supabase } from './supabase'

export type FirmWhy = 'registered' | 'tagged' | 'dated'
export type FirmCar = { rco_no: string; advisor_name: string | null; why: FirmWhy }
type Input = { tgt: string | null; status: string | null }
const up = (s: unknown) => String(s ?? '').trim().toUpperCase()

export async function getFirmForecast(month: string, forecastList: { rco_no: string; advisor_name: string | null }[]) {
  const { data: rows } = await supabase.from('order_inputs').select('rco_no,tgt_reg_date,order_status').limit(5000)
  const input = new Map<string, Input>((rows ?? []).map(r => [up(r.rco_no), { tgt: r.tgt_reg_date ? String(r.tgt_reg_date) : null, status: r.order_status ?? null }]))

  // Bookings the owner marked Tagged / Registered that have no car linked yet (not in forecastList).
  const inList = new Set(forecastList.map(c => up(c.rco_no)))
  const extraRco = [...input.entries()].filter(([k, v]) => !inList.has(k) && (v.status === 'tagged' || v.status === 'registered')).map(([k]) => k)
  const extra: { rco_no: string; advisor_name: string | null }[] = []
  if (extraRco.length) {
    const [{ data: open }, { data: sold }] = await Promise.all([
      // JPJ Reg = Y cars already count as registered today (lib/jpj.ts) — not on the way.
      supabase.from('dealer_orders').select('rco_no,advisor_name').eq('active', true).or('jpj_reg.is.null,jpj_reg.eq.false').in('rco_no', extraRco),
      supabase.from('dealer_sales').select('rco_no').in('rco_no', extraRco),
    ])
    const soldSet = new Set((sold ?? []).map(s => up(s.rco_no)))
    for (const o of open ?? []) if (!soldSet.has(up(o.rco_no))) extra.push({ rco_no: o.rco_no, advisor_name: o.advisor_name })
  }

  const whyOf = (rco: string): FirmWhy | null => {
    const v = input.get(up(rco))
    if (!v) return null
    const m = v.tgt?.slice(0, 7) ?? null
    if (v.status === 'registered') return 'registered'
    if (m === month) return 'dated'
    if (v.status === 'tagged' && !(m && m > month)) return 'tagged'
    return null
  }
  const firm: FirmCar[] = []
  for (const c of [...forecastList, ...extra]) {
    const why = whyOf(c.rco_no)
    if (why) firm.push({ rco_no: c.rco_no, advisor_name: c.advisor_name, why })
  }
  const count = (w: FirmWhy) => firm.filter(f => f.why === w).length
  // Cars on the way with neither a target reg date nor an owner status.
  const unknown = forecastList.filter(c => { const v = input.get(up(c.rco_no)); return !v?.tgt && !v?.status })
  const later = forecastList.filter(c => { const v = input.get(up(c.rco_no)); return !whyOf(c.rco_no) && !!v?.tgt })
  return { firm, registered: count('registered'), tagged: count('tagged'), dated: count('dated'), unknown, later, input }
}
