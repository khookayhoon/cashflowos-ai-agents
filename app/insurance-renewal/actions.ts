'use server'

// Insurance Renewal tab › mark a policy Renewed (insurer, cover note, premium) or Not renewing (reason).
// The SA sees and marks their own; Owner / Manager / Executive mark any. Stored in insurance_followups.
// "Renewed" counts only when Toyota's next VD130R1 report also shows it (lib/insurance.ts).
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { insuranceOwnerOk } from '@/lib/insurance'

type Result = { ok: boolean; message: string }
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

export async function saveInsFollowup(input: { key: string; outcome: 'renewed' | 'not_renewing'; insurer?: string; cover_note?: string; premium?: string; reason?: string }): Promise<Result> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const key = clean(input?.key, 120)
  if (!/^(1|R):[A-Z0-9\-/.]{2,60}:\d{4}-\d{2}-\d{2}$/.test(key)) return { ok: false, message: 'Unknown policy.' }
  const outcome = input?.outcome
  if (outcome !== 'renewed' && outcome !== 'not_renewing') return { ok: false, message: 'Choose Renewed or Not renewing.' }
  if (!(await insuranceOwnerOk(user, key))) return { ok: false, message: 'This customer is followed up by another SA.' }
  const premiumRaw = clean(input?.premium, 12).replace(/^RM/i, '').replace(/,/g, '')
  const premium = premiumRaw ? Number(premiumRaw) : null
  if (premium != null && !(Number.isFinite(premium) && premium >= 0 && premium < 1_000_000)) return { ok: false, message: 'Premium should be a number, e.g. 2450.' }
  const reason = clean(input?.reason, 160)
  if (outcome === 'not_renewing' && !reason) return { ok: false, message: 'Say why the customer isn’t renewing.' }
  const row = {
    policy_key: key, outcome,
    insurer: outcome === 'renewed' ? clean(input?.insurer, 40) || null : null,
    cover_note: outcome === 'renewed' ? clean(input?.cover_note, 40) || null : null,
    premium: outcome === 'renewed' ? premium : null,
    reason: outcome === 'not_renewing' ? reason : null,
    by_name: user.name ?? user.email, updated_at: new Date().toISOString(),
  }
  const { error } = await supabase.from('insurance_followups').upsert(row, { onConflict: 'policy_key' })
  if (error) return { ok: false, message: `Could not save: ${error.message}` }
  await logActivity(user, 'insurance_followup', { key, outcome })
  revalidatePath('/insurance-renewal')
  return { ok: true, message: outcome === 'renewed' ? 'Marked renewed.' : 'Marked not renewing.' }
}

export async function clearInsFollowup(input: { key: string }): Promise<Result> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const key = clean(input?.key, 120)
  if (!(await insuranceOwnerOk(user, key))) return { ok: false, message: 'This customer is followed up by another SA.' }
  const { error } = await supabase.from('insurance_followups').delete().eq('policy_key', key)
  if (error) return { ok: false, message: `Could not undo: ${error.message}` }
  await logActivity(user, 'insurance_followup_undo', { key })
  revalidatePath('/insurance-renewal')
  return { ok: true, message: 'Undone.' }
}
