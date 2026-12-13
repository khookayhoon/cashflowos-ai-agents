'use server'

// Stock tab › RCO/Outlet: tag a booking to a car, or mark the car as a transfer out
// (swap out / D2D out). Owner + Manager only. Toyota's export stays the official record:
// a car that already shows a booking in the export can't be tagged here.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getStockList, matches, type TagKind } from '@/lib/dealer/stock-list'

export type TagResult = { ok: boolean; message: string }
const TAGGERS = ['owner', 'manager'] as const
const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '')

export async function tagCar(input: { carKey: string; kind: TagKind; rcoNo?: string; outlet?: string; note?: string }): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const kind = input?.kind
  if (!['order', 'swap_out', 'd2d_out'].includes(kind)) return { ok: false, message: 'Choose a booking or a transfer type.' }
  const { cars, nextCars, openBookings, outlets } = await getStockList(user)
  const car = [...cars, ...nextCars].find(c => c.car_key === input.carKey)
  if (!car) return { ok: false, message: 'That car is no longer in the stock list — refresh the page.' }
  if (car.export_rco) return { ok: false, message: `Toyota already shows booking ${car.export_rco} on this car.` }
  if (car.tag) return { ok: false, message: 'This car is already tagged — remove that tag first.' }

  const row: Record<string, unknown> = { car_key: car.car_key, kind, chassis_no: car.chassis, model_code: car.model_code, tagged_by: user.email, note: clean(input.note, 200) || null }
  if (kind === 'order') {
    const rco = clean(input.rcoNo, 20).toUpperCase()
    const b = openBookings.find(o => o.rco_no === rco)
    if (!b) return { ok: false, message: 'That booking is not open or already has a car.' }
    if (!matches(car, b)) return { ok: false, message: 'Model code, colour or optional accessories don’t match this car.' }
    row.rco_no = rco
  } else {
    const code = clean(input.outlet, 20).toUpperCase()
    if (!outlets.some(o => o.outlet_code.toUpperCase() === code)) return { ok: false, message: 'Choose an outlet code from the list (Master Reference › Outlets).' }
    row.outlet = code
  }
  const { error } = await supabase.from('stock_tags').insert(row)
  if (error) return { ok: false, message: error.code === '23505' ? 'That booking or car was just tagged by someone else — refresh.' : `Could not save: ${error.message}` }
  await logActivity(user, 'stock_tag', { car: car.car_key, chassis: car.chassis, kind, rco: row.rco_no ?? null, outlet: row.outlet ?? null })
  revalidatePath('/stock')
  revalidatePath('/sales')
  return { ok: true, message: kind === 'order' ? `Tagged ${row.rco_no}.` : `Marked ${kind === 'swap_out' ? 'swap out' : 'D2D out'} → ${row.outlet}.` }
}

export async function untagCar(carKey: string): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const key = clean(carKey, 120)
  const { data, error } = await supabase.from('stock_tags').delete().eq('car_key', key).select('car_key,kind,rco_no,outlet')
  if (error) return { ok: false, message: `Could not remove: ${error.message}` }
  if (!data?.length) return { ok: false, message: 'Tag already removed — refresh.' }
  await logActivity(user, 'stock_untag', { car: key, kind: data[0].kind, rco: data[0].rco_no, outlet: data[0].outlet })
  revalidatePath('/stock')
  revalidatePath('/sales')
  return { ok: true, message: 'Tag removed.' }
}
