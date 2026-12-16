'use server'

// Disbursement steps: the SA ticks Delivered (date), the document checklist and Submitted (date) for
// their own financed cars. Owner / Manager / Admin may correct any car.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { advisorOwns } from '@/lib/dealer/data'
import { DOCS } from '@/lib/disbursement'

export type DisbResult = { ok: boolean; message: string }
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

export async function saveDisbStep(input: { chassis: string; delivered_on: string; submitted_on: string; docs: Record<string, boolean> }): Promise<DisbResult> {
  const user = await requireUser(['owner', 'manager', 'admin', 'advisor'])
  const chassis = String(input?.chassis ?? '').trim().toUpperCase().slice(0, 30)
  if (!/^[A-Z0-9]{8,25}$/.test(chassis)) return { ok: false, message: 'Unknown car.' }
  const { data: sale } = await supabase.from('dealer_sales').select('chassis_no,reg_date').eq('chassis_no', chassis).maybeSingle()
  if (!sale) return { ok: false, message: 'That car isn’t in the sales export.' }
  if (user.role === 'advisor' && !(await advisorOwns(user, { chassis_no: chassis }))) return { ok: false, message: 'You can only update your own cars.' }
  const delivered = String(input.delivered_on ?? '').trim()
  const submitted = String(input.submitted_on ?? '').trim()
  if (delivered && !isDate(delivered)) return { ok: false, message: 'Pick the delivery date from the calendar.' }
  if (submitted && !isDate(submitted)) return { ok: false, message: 'Pick the submission date from the calendar.' }
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  if ((delivered && delivered > today) || (submitted && submitted > today)) return { ok: false, message: 'Dates can’t be in the future.' }
  if (submitted && !delivered) return { ok: false, message: 'Key in the delivery date first.' }
  if (submitted && delivered && submitted < delivered) return { ok: false, message: 'Submission can’t be before delivery.' }
  const docs = Object.fromEntries(DOCS.map(d => [d.key, !!input.docs?.[d.key]]))
  const { data: prev } = await supabase.from('records').select('meta').eq('sync_key', `disb:${chassis}`).maybeSingle()
  if (submitted && DOCS.some(d => !docs[d.key])) return { ok: false, message: `Tick every document before marking submitted: ${DOCS.filter(d => !docs[d.key]).map(d => d.label).join(', ')}.` }
  const { error } = await supabase.from('records').upsert({
    sync_key: `disb:${chassis}`, category: 'disb', title: chassis, status: submitted ? 'submitted' : delivered ? 'delivered' : 'registered', amount: 0,
    meta: { chassis, delivered_on: delivered || null, submitted_on: submitted || null, docs, no_timer: prev?.meta?.no_timer ?? null, updated_by: user.name ?? user.email, updated_at: new Date().toISOString() },
  }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'disb_step', { chassis, delivered, submitted })
  revalidatePath('/cash-in')
  return { ok: true, message: 'Saved.' }
}

/** Special case: Owner / Manager / Executive switch the follow-up timer off (or back on) for a car. */
export async function setNoTimer(input: { chassis: string; off: boolean; reason: string }): Promise<DisbResult> {
  const user = await requireUser(['owner', 'manager', 'executive'])
  const chassis = String(input?.chassis ?? '').trim().toUpperCase().slice(0, 30)
  if (!/^[A-Z0-9]{8,25}$/.test(chassis)) return { ok: false, message: 'Unknown car.' }
  const reason = String(input?.reason ?? '').trim().slice(0, 200)
  if (input.off && reason.length < 4) return { ok: false, message: 'Write why this case needs no follow-up timer.' }
  const { data: prev } = await supabase.from('records').select('meta,status').eq('sync_key', `disb:${chassis}`).maybeSingle()
  const meta = { ...(prev?.meta ?? { chassis, delivered_on: null, submitted_on: null, docs: {} }), no_timer: input.off ? { reason, by: user.name ?? user.email, at: new Date().toISOString() } : null }
  const { error } = await supabase.from('records').upsert({ sync_key: `disb:${chassis}`, category: 'disb', title: chassis, status: prev?.status ?? 'registered', amount: 0, meta }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, input.off ? 'disb_timer_off' : 'disb_timer_on', { chassis, reason })
  revalidatePath('/cash-in')
  return { ok: true, message: input.off ? 'Timer switched off for this car.' : 'Timer switched back on.' }
}
