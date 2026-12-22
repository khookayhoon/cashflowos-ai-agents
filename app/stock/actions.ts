'use server'

// Stock tab › RCO/Outlet: tag a booking to a car, or mark the car as a transfer out
// (swap out / D2D out). Owner + Manager only. Toyota's export stays the official record:
// a car that already shows a booking in the export can't be tagged here.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getStockList, matches, cleanColour, type TagKind } from '@/lib/dealer/stock-list'
import { advisorOwns } from '@/lib/dealer/data'
import { PLAN_TYPES } from '@/lib/plan-types'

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
  // A stock request for this booking is now done.
  if (kind === 'order' && row.rco_no) await supabase.from('records').update({ status: 'done' }).eq('sync_key', `stock_req:${row.rco_no}`)
  revalidatePath('/stock')
  revalidatePath('/sales')
  revalidatePath('/orders')
  return { ok: true, message: kind === 'order' ? `Tagged ${row.rco_no}.` : `Marked ${kind === 'swap_out' ? 'swap out' : 'D2D out'} → ${row.outlet}.` }
}

// New stock not in the owner's FDP N sheet: Owner/Manager set Type / From / Month here.
export async function setCarPlan(input: { carKey: string; type: string; from: string; month: string }): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const type = clean(input?.type, 10).toUpperCase()
  if (!(PLAN_TYPES as readonly string[]).includes(type)) return { ok: false, message: 'Choose a type.' }
  const month = clean(input?.month, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, message: 'Choose the month.' }
  const { cars, nextCars, allOutlets } = await getStockList(user)
  const car = [...cars, ...nextCars].find(c => c.car_key === input.carKey)
  if (!car) return { ok: false, message: 'That car is no longer in the stock list — refresh the page.' }
  const from = clean(input?.from, 20).toUpperCase()
  if (!allOutlets.some(o => o.outlet_code.toUpperCase() === from)) return { ok: false, message: 'Choose the outlet it came from.' }
  const { error } = await supabase.from('car_plan').upsert({ car_key: car.car_key, in_type: type, from_code: from, month, chassis_no: car.chassis, set_by: user.email, set_at: new Date().toISOString() }, { onConflict: 'car_key' })
  if (error) return { ok: false, message: `Could not save: ${error.message}` }
  await logActivity(user, 'stock_plan', { car: car.car_key, chassis: car.chassis, type, from, month })
  revalidatePath('/stock')
  return { ok: true, message: `Saved: ${type} from ${from}.` }
}

export async function clearCarPlan(carKey: string): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const { data, error } = await supabase.from('car_plan').delete().eq('car_key', clean(carKey, 120)).select('car_key')
  if (error) return { ok: false, message: `Could not clear: ${error.message}` }
  if (!data?.length) return { ok: false, message: 'Already cleared — refresh.' }
  await logActivity(user, 'stock_plan_clear', { car: carKey })
  revalidatePath('/stock')
  return { ok: true, message: 'Cleared.' }
}

// Month rollover: after the owner has updated all stock, start the new month's list.
// Last month's remaining cars then show as CF-…, and last month's N+1 FDP becomes this month's N.
export async function startStockMonth(): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const { month, calendarMonth, needsRollover } = await getStockList(user)
  if (!needsRollover) return { ok: false, message: `The ${month} list is already current.` }
  const { error } = await supabase.from('app_settings').upsert({ key: 'stock_month', value: calendarMonth, updated_by: user.email, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) return { ok: false, message: `Could not start the new month: ${error.message}` }
  await logActivity(user, 'stock_month_start', { from: month, to: calendarMonth })
  revalidatePath('/stock')
  return { ok: true, message: `Started the ${calendarMonth} list.` }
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

// ── Stock requests (owner, 16 Dec 2026) ──────────────────────────────────────────────────
// SA attaches the LoU / cash proof on the order, then presses Request. The Owner / Manager sees it on
// the Stock tab: tag a matching free car, or send the renamed file to the Hiewa WhatsApp group and
// mark "requested from Hiewa". Stored in records (category 'stock_req', sync_key 'stock_req:<RCO>').
export async function requestStock(rcoNo: string): Promise<TagResult> {
  const user = await requireUser(['owner', 'manager', 'advisor'])
  const rco = clean(rcoNo, 20).toUpperCase()
  const { data: order } = await supabase.from('dealer_orders').select('rco_no,advisor_name,customer_name,model_code,ext_colour,opt_accy,matched_chassis').eq('rco_no', rco).eq('active', true).maybeSingle()
  if (!order) return { ok: false, message: 'That booking is no longer open — refresh the page.' }
  if (user.role === 'advisor' && !(await advisorOwns(user, { rco_no: rco }))) return { ok: false, message: 'You can only request stock for your own bookings.' }
  if (order.matched_chassis) return { ok: false, message: `This booking already has a car (${order.matched_chassis}).` }
  const { data: lou } = await supabase.from('order_lou').select('id,finance,file_name').eq('rco_no', rco).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!lou) return { ok: false, message: 'Attach the LoU (loan) or RCO page 1 (cash) first, then press Request.' }
  const { data: existing } = await supabase.from('records').select('id,status').eq('sync_key', `stock_req:${rco}`).maybeSingle()
  if (existing && existing.status !== 'cancelled') return { ok: false, message: 'Stock was already requested for this booking.' }
  const { error } = await supabase.from('records').upsert({
    sync_key: `stock_req:${rco}`, category: 'stock_req', title: String(order.customer_name ?? rco), status: 'requested', amount: 0,
    meta: {
      rco_no: rco, advisor_name: order.advisor_name, customer: order.customer_name, model_code: order.model_code, colour: cleanColour(order.ext_colour), accy: order.opt_accy ? String(order.opt_accy).toUpperCase() : null,
      lou_id: lou.id, finance: lou.finance, file_name: lou.file_name, requested_at: new Date().toISOString(), requested_by: user.name ?? user.email,
    },
  }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'stock_requested', { rco })
  revalidatePath('/orders')
  revalidatePath('/stock')
  return { ok: true, message: 'Stock requested — management will tag a car or request it from Hiewa.' }
}

export async function markHiewaRequested(rcoNo: string): Promise<TagResult> {
  const user = await requireUser(['owner', 'manager'])
  const rco = clean(rcoNo, 20).toUpperCase()
  const { data: r } = await supabase.from('records').select('id,meta').eq('sync_key', `stock_req:${rco}`).maybeSingle()
  if (!r) return { ok: false, message: 'Request not found.' }
  const { error } = await supabase.from('records').update({ status: 'hiewa', meta: { ...r.meta, hiewa_at: new Date().toISOString(), hiewa_by: user.name ?? user.email } }).eq('id', r.id)
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'stock_requested_hiewa', { rco })
  revalidatePath('/stock')
  revalidatePath('/orders')
  return { ok: true, message: 'Marked as requested from Hiewa.' }
}

// ── PDS / LSVM ticks (owner, 17 Dec 2026) ────────────────────────────────────────────────
// Owner / Manager / Executive tick that the service team did the Pre-Delivery Service (PDS) or the
// Long Storage Vehicle Maintenance check (LSVM) on a ready-stock car. Stored in records
// (category 'car_check', sync_key 'car_check:<chassis>'). LSVM needs PDS first.
export async function setCarCheck(input: { chassis: string; kind: 'pds' | 'lsvm'; on: boolean }): Promise<TagResult> {
  const user = await requireUser(['owner', 'manager', 'executive'])
  // The chassis, or the car's key (month:seq) when no chassis is assigned yet.
  const chassis = clean(input?.chassis, 80).toUpperCase()
  const kind = input?.kind
  if (!/^[A-Z0-9:_\-.|/ ]{3,80}$/.test(chassis)) return { ok: false, message: 'Unknown car.' }
  if (kind !== 'pds' && kind !== 'lsvm') return { ok: false, message: 'Unknown check.' }
  const key = `car_check:${chassis}`
  const { data: prev } = await supabase.from('records').select('meta').eq('sync_key', key).maybeSingle()
  const m: Record<string, unknown> = { chassis, ...(prev?.meta ?? {}) }
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  if (kind === 'lsvm' && input.on && !m.pds_on) return { ok: false, message: 'Tick PDS first — LSVM comes after PDS.' }
  if (kind === 'pds' && !input.on && m.lsvm_on) return { ok: false, message: 'Untick LSVM first.' }
  m[`${kind}_on`] = input.on ? today : null
  m[`${kind}_by`] = input.on ? (user.name ?? user.email) : null
  const { error } = await supabase.from('records').upsert({ sync_key: key, category: 'car_check', title: chassis, status: m.lsvm_on ? 'lsvm' : m.pds_on ? 'pds' : 'none', amount: 0, meta: m }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: `Could not save: ${error.message}` }
  await logActivity(user, 'car_check', { chassis, kind, on: input.on })
  revalidatePath('/stock')
  revalidatePath('/')
  return { ok: true, message: input.on ? `${kind.toUpperCase()} ticked.` : `${kind.toUpperCase()} unticked.` }
}

// ── Cars added by hand (owner, 17 Dec 2026 — replaces the FDP N sheet's extra rows) ─────────
// A D2D car bought from another dealer, or a car pending transfer with only a Seq#, that no Toyota
// report shows yet. Stored in records (category 'manual_car'). When Toyota's report later shows the
// same chassis (or month + Seq#), the Stock tab uses Toyota's row and carries the Type / From over.
export async function addManualCar(input: { type: string; from: string; month: string; seq: string; model_code: string; colour: string; chassis: string; rco_no: string; opt_accy?: string }): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const type = clean(input?.type, 10).toUpperCase()
  if (!(PLAN_TYPES as readonly string[]).includes(type)) return { ok: false, message: 'Choose a type.' }
  const month = clean(input?.month, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, message: 'Choose the month.' }
  const seq = clean(input?.seq, 12)
  const chassis = clean(input?.chassis, 25).toUpperCase()
  if (!seq && !chassis) return { ok: false, message: 'Key in the Seq# or the chassis.' }
  if (chassis && !/^[A-Z0-9]{8,25}$/.test(chassis)) return { ok: false, message: 'That chassis number doesn’t look right.' }
  const model = clean(input?.model_code, 30).toUpperCase()
  const rco = clean(input?.rco_no, 20).toUpperCase()
  const { allOutlets } = await getStockList(user)
  const from = clean(input?.from, 20).toUpperCase()
  if (!allOutlets.some(o => o.outlet_code.toUpperCase() === from)) return { ok: false, message: 'Choose the outlet it comes from.' }
  let customer: string | null = null, sa: string | null = null, orderModel: string | null = null, bookingAccy: string | null = null
  const colourIn = clean(input?.colour, 10).toUpperCase()
  const n = (x: unknown) => String(x ?? '').replace(/\s+/g, '').toUpperCase()
  // Cross-check with Toyota's reports before adding (owner, 17 Dec 2026).
  if (chassis) {
    const [{ data: inStock }, { data: sold }] = await Promise.all([
      supabase.from('dealer_stock').select('stock_type').eq('active', true).eq('chassis_no', chassis).limit(1),
      supabase.from('dealer_sales').select('reg_date').eq('chassis_no', chassis).limit(1),
    ])
    if (inStock?.length) return { ok: false, message: `Chassis ${chassis} is already in TOTAL_STOCK (${inStock[0].stock_type}) — no need to add it; use Edit on its Type instead.` }
    if (sold?.length) return { ok: false, message: `Chassis ${chassis} is already sold (in the Sales Register).` }
  }
  if (seq) {
    const [{ data: st }, { data: al }] = await Promise.all([
      supabase.from('dealer_stock').select('chassis_no,model_code,fdp_month').eq('active', true).eq('fdp_seq', seq),
      supabase.from('dealer_allocations').select('fdp_type,model_code,allocation_plan_date').eq('active', true).eq('fdp_seq', seq),
    ])
    const same = [...(st ?? []).filter(x => String(x.fdp_month ?? '').startsWith(month)), ...(al ?? []).filter(x => String(x.allocation_plan_date ?? '').startsWith(month))]
    if (same.length) return { ok: false, message: `Seq# ${seq} (${month}) is already in Toyota’s report — use Edit on that car’s Type instead of adding it.` }
  }
  if (rco) {
    const { data: o } = await supabase.from('dealer_orders').select('customer_name,advisor_name,model_code,ext_colour,opt_accy,matched_chassis').eq('rco_no', rco).maybeSingle()
    if (!o) return { ok: false, message: `Booking ${rco} isn’t in STM.` }
    if (model && o.model_code && n(model) !== n(o.model_code)) return { ok: false, message: `Booking ${rco} is for ${o.model_code}, not ${model} — check the model code.` }
    if (colourIn && o.ext_colour && n(colourIn) !== n(o.ext_colour)) return { ok: false, message: `Booking ${rco} is colour ${o.ext_colour}, not ${colourIn} — check the colour.` }
    const { data: linked } = await supabase.from('dealer_stock').select('chassis_no').eq('active', true).eq('rco_no', rco).limit(1)
    if (linked?.length) return { ok: false, message: `Booking ${rco} already has chassis ${linked[0].chassis_no} in TOTAL_STOCK.` }
    customer = o.customer_name; sa = o.advisor_name; orderModel = o.model_code
    bookingAccy = o.opt_accy ?? null
  }
  if (!model && !orderModel) return { ok: false, message: 'Key in the model code (or a booking that has one).' }
  const key = seq ? `${month}:${seq}` : `CH:${chassis}`
  const { error } = await supabase.from('records').upsert({
    sync_key: `manual_car:${key}`, category: 'manual_car', title: seq ? `Seq ${seq}` : chassis, status: 'active', amount: 0,
    meta: { key, in_type: type, from_code: from, month, seq: seq || null, model_code: model || orderModel, colour: colourIn || null, opt_accy: clean(input?.opt_accy, 20).toUpperCase() || bookingAccy, chassis: chassis || null, rco_no: rco || null, customer, sa, added_by: user.name ?? user.email, added_at: new Date().toISOString() },
  }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: `Could not save: ${error.message}` }
  await logActivity(user, 'manual_car_add', { key, type, from, rco: rco || null })
  revalidatePath('/stock')
  return { ok: true, message: 'Car added.' }
}

export async function removeManualCar(syncKey: string): Promise<TagResult> {
  const user = await requireUser([...TAGGERS])
  const key = clean(syncKey, 120)
  if (!key.startsWith('manual_car:')) return { ok: false, message: 'Unknown car.' }
  const { data, error } = await supabase.from('records').delete().eq('sync_key', key).select('sync_key')
  if (error) return { ok: false, message: `Could not remove: ${error.message}` }
  if (!data?.length) return { ok: false, message: 'Already removed — refresh.' }
  await logActivity(user, 'manual_car_remove', { key })
  revalidatePath('/stock')
  return { ok: true, message: 'Removed.' }
}
