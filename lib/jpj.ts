import 'server-only'
// Registered today but not invoiced yet (owner, 16 Dec 2026): STM Outstanding column V "JPJ Reg" = Y on
// an open booking means the car was registered with JPJ, but it isn't in the Sales Register yet.
// Those cars count as registered TODAY until the Sales Register catches up (then the sales row wins).
import { supabase } from './supabase'

export type JpjCar = { rco_no: string; chassis_no: string | null; model_code: string | null; advisor_name: string | null; customer_name: string | null; rco_date: string | null; reg_date: string }

const up = (s: unknown) => String(s ?? '').trim().toUpperCase()
const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

export async function getJpjRegistered(advisorName?: string | null): Promise<JpjCar[]> {
  let q = supabase.from('dealer_orders').select('rco_no,matched_chassis,model_code,advisor_name,customer_name,rco_date').eq('active', true).eq('jpj_reg', true)
  if (advisorName) q = q.ilike('advisor_name', advisorName)
  const { data: open } = await q
  if (!open?.length) return []
  const rcos = open.map(o => o.rco_no)
  const chassis = open.map(o => o.matched_chassis).filter(Boolean) as string[]
  const [{ data: byRco }, { data: byChassis }] = await Promise.all([
    supabase.from('dealer_sales').select('rco_no').in('rco_no', rcos),
    chassis.length ? supabase.from('dealer_sales').select('chassis_no').in('chassis_no', chassis) : Promise.resolve({ data: [] as { chassis_no: string }[] }),
  ])
  const soldRco = new Set((byRco ?? []).map(s => up(s.rco_no)))
  const soldChassis = new Set((byChassis ?? []).map(s => up(s.chassis_no)))
  const today = todayMY()
  return open
    .filter(o => !soldRco.has(up(o.rco_no)) && !(o.matched_chassis && soldChassis.has(up(o.matched_chassis))))
    .map(o => ({ rco_no: o.rco_no, chassis_no: o.matched_chassis ?? null, model_code: o.model_code ?? null, advisor_name: o.advisor_name ?? null, customer_name: o.customer_name ?? null, rco_date: o.rco_date ?? null, reg_date: today }))
}
