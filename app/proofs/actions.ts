'use server'

// Verify / reject a payment proof. Admin, Owner, Manager, Executive (no RM limit).
// Only a 'submitted' proof can be decided (guarded inside the UPDATE, so two people
// clicking at once can't both win). A verified BANK DISBURSEMENT marks the synced
// Cash In row (sync_key 'bank:<chassis>') as paid. Booking fee / down payment /
// insurance proofs never touch Cash In — the sync already records those amounts.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { can } from '@/lib/roles'
import { PROOF_LABEL, type ProofKind } from '@/lib/dealer/types'

export type ProofResult = { ok: boolean; message: string }

const refresh = () => {
  revalidatePath('/sales')
  revalidatePath('/orders')
  revalidatePath('/cash-in')
}

async function checker() {
  const user = await requireUser()
  if (!can.verifyPayment(user.role)) throw new Error("You don't have permission to check payment proofs.")
  return user
}

export async function verifyProof(id: number): Promise<ProofResult> {
  const user = await checker()
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'Unknown proof.' }

  const { data, error } = await supabase
    .from('payment_proofs')
    .update({ status: 'verified', verified_by: user.id, verified_by_name: user.name, verified_at: new Date().toISOString(), reject_reason: null })
    .eq('id', id)
    .eq('status', 'submitted')
    .select('id,kind,chassis_no,rco_no,amount,received_date')
    .maybeSingle()
  if (error) return { ok: false, message: 'Could not save — please try again.' }
  if (!data) return { ok: false, message: 'Already checked by someone else — refresh to see the latest.' }

  const p = data as { id: number; kind: ProofKind; chassis_no: string | null; rco_no: string | null; amount: number; received_date: string }
  let extra = ''
  if (p.kind === 'bank_disbursement' && p.chassis_no) {
    const key = 'bank:' + p.chassis_no
    const { data: rec } = await supabase.from('records').select('id,meta').eq('sync_key', key).maybeSingle()
    if (rec) {
      const meta = { ...((rec as any).meta ?? {}), verified_proof_id: p.id, received_date: p.received_date }
      const { error: upErr } = await supabase.from('records').update({ status: 'paid', meta }).eq('id', (rec as any).id)
      extra = upErr ? ' (Cash In row could not be updated — tell the Owner.)' : ' Cash In marked paid.'
    } else {
      extra = ' (No matching Cash In row yet — it will show as received after the next sync.)'
    }
  }

  await logActivity(user, 'proof_verified', { id: p.id, kind: p.kind, amount: Number(p.amount), chassis_no: p.chassis_no, rco_no: p.rco_no })
  refresh()
  return { ok: true, message: `✅ ${PROOF_LABEL[p.kind] ?? p.kind} verified.${extra}` }
}

export async function rejectProof(id: number, reason: string): Promise<ProofResult> {
  const user = await checker()
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'Unknown proof.' }
  const why = (typeof reason === 'string' ? reason : '').trim().slice(0, 300)
  if (!why) return { ok: false, message: 'Please give a reason so the advisor knows what to fix.' }

  const { data, error } = await supabase
    .from('payment_proofs')
    .update({ status: 'rejected', reject_reason: why, verified_by: user.id, verified_by_name: user.name, verified_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'submitted')
    .select('id,kind,chassis_no,rco_no,amount')
    .maybeSingle()
  if (error) return { ok: false, message: 'Could not save — please try again.' }
  if (!data) return { ok: false, message: 'Already checked by someone else — refresh to see the latest.' }

  const p = data as { id: number; kind: ProofKind; chassis_no: string | null; rco_no: string | null; amount: number }
  await logActivity(user, 'proof_rejected', { id: p.id, kind: p.kind, amount: Number(p.amount), chassis_no: p.chassis_no, rco_no: p.rco_no, reason: why })
  refresh()
  return { ok: true, message: `❌ ${PROOF_LABEL[p.kind] ?? p.kind} rejected.` }
}
