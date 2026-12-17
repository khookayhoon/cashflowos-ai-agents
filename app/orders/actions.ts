'use server'

// Orders tab inputs per booking (RCO), kept in order_inputs:
//   • Status (Pending / Tagged / Registered) — Owner / Manager tag it.
//   • Order Type (Cash / Loan / PO) and Tgt Reg (target registration date) — the SA keys these
//     in for their OWN bookings (from the Advisor view). Owner / Manager only see them.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { advisorOwns, ORDER_STATUSES, PAYMENT_TYPES } from '@/lib/dealer/data'
import { CANCEL_REASONS } from '@/lib/cancel-reasons'

export type InputResult = { ok: boolean; message: string }
export type OrderField = 'payment_type' | 'tgt_reg_date' | 'order_status'

/** 'dd/mm/yy' (or 'dd/mm/yyyy', or 'YYYY-MM-DD') → 'YYYY-MM-DD'; '' → null; invalid → undefined. */
function parseDate(raw: string): string | null | undefined {
  if (!raw) return null
  let y: number, m: number, d: number
  const dmy = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/.exec(raw)
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3].length === 2 ? '20' + dmy[3] : dmy[3])]
  else if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
  else return undefined
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export async function setOrderInput(input: { rcoNo: string; field: OrderField; value: string }): Promise<InputResult> {
  const user = await requireUser(['owner', 'manager', 'advisor'])
  const field = input?.field
  const rco = typeof input?.rcoNo === 'string' ? input.rcoNo.trim().toUpperCase().slice(0, 20) : ''
  if (!rco) return { ok: false, message: 'Missing RCO#.' }

  // Who may change what.
  if (field === 'order_status') {
    if (user.role !== 'owner' && user.role !== 'manager') return { ok: false, message: 'Only the Owner or Manager can tag the status.' }
  } else if (field === 'payment_type' || field === 'tgt_reg_date') {
    if (user.role !== 'advisor') return { ok: false, message: 'The SA keys this in for their own booking.' }
    if (!(await advisorOwns(user, { rco_no: rco }))) return { ok: false, message: 'You can only update your own bookings.' }
  } else {
    return { ok: false, message: 'Unknown field.' }
  }

  const { data: order } = await supabase.from('dealer_orders').select('rco_no,advisor_name,model_code,customer_name,rco_date,matched_chassis').eq('rco_no', rco).eq('active', true).maybeSingle()
  // A booking parked at another outlet may have left our STM — its Status can still be changed.
  const { data: parkRows } = field === 'order_status'
    ? await supabase.from('records').select('sync_key,meta').in('sync_key', [`park_out:${rco}`, `park_in:${rco}`])
    : { data: [] as { sync_key: string; meta: any }[] }
  const parkRow = (parkRows ?? [])[0] ?? null
  if (!order && !parkRow) return { ok: false, message: 'That booking is no longer open — refresh the page.' }

  const raw = typeof input?.value === 'string' ? input.value.trim() : ''
  const row: Record<string, unknown> = { rco_no: rco, updated_by: user.email, updated_at: new Date().toISOString() }
  if (field === 'payment_type') {
    if (raw && !PAYMENT_TYPES.some(([k]) => k === raw)) return { ok: false, message: 'Choose Cash, Loan or PO.' }
    row.payment_type = raw || null
  } else if (field === 'order_status') {
    if (raw && !ORDER_STATUSES.some(([k]) => k === raw)) return { ok: false, message: 'Choose Awaiting, Parked, Parking, Pending, Registered or Tagged.' }
    row.order_status = raw || null
  } else {
    const date = parseDate(raw)
    if (date === undefined) return { ok: false, message: 'Key in the date as dd/mm/yy, e.g. 20/12/26.' }
    row.tgt_reg_date = date
  }

  const { error } = await supabase.from('order_inputs').upsert(row, { onConflict: 'rco_no' })
  if (error) return { ok: false, message: /check constraint/i.test(error.message) ? 'The new statuses need a one-time database update (supabase/order-status-park.sql).' : `Could not save: ${error.message}` }

  // Parking / Parked (lib/park.ts): keep our own copy — park_out:<RCO> / park_in:<RCO> — so the car is still
  // counted the right way after it leaves our STM or is changed to Registered.
  if (field === 'order_status') {
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
    const prev = (parkRow?.meta ?? null) as Record<string, unknown> | null
    const prevKind = parkRow ? (String(parkRow.sync_key).startsWith('park_in:') ? 'in' : 'out') : null
    const kind = raw === 'parking' ? 'out' : raw === 'parked' ? 'in' : raw === 'registered' ? prevKind : null
    if (parkRow && prevKind !== kind) await supabase.from('records').delete().eq('sync_key', parkRow.sync_key)
    if (kind) {
      const meta = {
        rco_no: rco,
        advisor_name: order?.advisor_name ?? prev?.advisor_name ?? null,
        model_code: order?.model_code ?? prev?.model_code ?? null,
        customer_name: order?.customer_name ?? prev?.customer_name ?? null,
        rco_date: order?.rco_date ?? prev?.rco_date ?? null,
        matched_chassis: order?.matched_chassis ?? prev?.matched_chassis ?? null,
        set_on: (prev?.set_on as string) ?? today,
        registered_on: raw === 'registered' ? ((prev?.registered_on as string) ?? today) : null,
      }
      await supabase.from('records').upsert({ sync_key: `park_${kind}:${rco}`, category: `park_${kind}`, title: rco, status: raw === 'registered' ? 'registered' : raw, amount: 0, meta: prevKind === kind ? meta : { ...meta, set_on: today, registered_on: raw === 'registered' ? today : null } }, { onConflict: 'sync_key' })
    }
  }
  await logActivity(user, 'order_input', { rco, field, value: raw || null })
  revalidatePath('/orders')
  return { ok: true, message: 'Saved.' }
}

// ── Cancellation reasons (owner, 16 Dec 2026) ─────────────────────────────────────────────
// When an order drops out of STM as cancelled, the SA (or Owner / Manager) records why.
// Stored in records (category 'cancel_reason', sync_key 'cancel:<RCO>').

export async function setCancelReason(input: { rcoNo: string; reason: string; note?: string }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser(['owner', 'manager', 'advisor'])
  const rco = String(input?.rcoNo ?? '').trim().toUpperCase().slice(0, 20)
  const reason = String(input?.reason ?? '')
  if (!(CANCEL_REASONS as readonly string[]).includes(reason)) return { ok: false, message: 'Pick a reason.' }
  const { data: o } = await supabase.from('dealer_orders').select('rco_no,closed_reason,customer_name').eq('rco_no', rco).maybeSingle()
  if (!o || o.closed_reason !== 'cancelled') return { ok: false, message: 'That order is not marked cancelled.' }
  if (user.role === 'advisor' && !(await advisorOwns(user, { rco_no: rco }))) return { ok: false, message: 'You can only explain your own cancellations.' }
  const { error } = await supabase.from('records').upsert({
    sync_key: `cancel:${rco}`, category: 'cancel_reason', title: String(o.customer_name ?? rco), status: 'done', amount: 0,
    meta: { rco_no: rco, reason, note: String(input?.note ?? '').trim().slice(0, 200) || null, by: user.name ?? user.email, at: new Date().toISOString() },
  }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'cancel_reason', { rco, reason })
  revalidatePath('/orders')
  return { ok: true, message: 'Saved.' }
}
