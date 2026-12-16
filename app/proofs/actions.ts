'use server'

// Verify / reject a payment proof. Admin, Owner, Manager, Executive (no RM limit).
// Only a 'submitted' proof can be decided (guarded inside the UPDATE, so two people
// clicking at once can't both win). A verified BANK DISBURSEMENT marks the synced
// Cash In row (sync_key 'bank:<chassis>') as paid. Booking fee / down payment /
// insurance proofs never touch Cash In — the sync already records those amounts.
import { notifyAdvisor, escHtml } from '@/lib/sos'
import { getAdvisors } from '@/lib/advisors'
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

export async function verifyProof(id: number, receiptNo?: string): Promise<ProofResult> {
  const user = await checker()
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'Unknown proof.' }
  // Disbursement slips: Admin checks the bank account first, then verifies with the receipt number issued.
  const receipt = String(receiptNo ?? '').trim().slice(0, 40)
  const { data: kindRow } = await supabase.from('payment_proofs').select('kind').eq('id', id).maybeSingle()
  if ((kindRow as any)?.kind === 'bank_disbursement' && receipt.length < 2) return { ok: false, message: 'Key in the receipt number you issued after seeing the money in the bank account.' }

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
      const meta = { ...((rec as any).meta ?? {}), verified_proof_id: p.id, received_date: p.received_date, receipt_no: receipt || null, receipt_by: user.name }
      const { error: upErr } = await supabase.from('records').update({ status: 'paid', meta }).eq('id', (rec as any).id)
      extra = upErr ? ' (Cash In row could not be updated — tell the Owner.)' : ` Marked received${receipt ? ` · receipt ${receipt}` : ''}.`
      // Keep the receipt on the car's steps record too (the sync rebuilds the bank row from proofs + this).
      const { data: dr } = await supabase.from('records').select('meta,status').eq('sync_key', `disb:${p.chassis_no}`).maybeSingle()
      await supabase.from('records').upsert({ sync_key: `disb:${p.chassis_no}`, category: 'disb', title: p.chassis_no, status: 'disbursed', amount: 0,
        meta: { ...((dr as any)?.meta ?? { chassis: p.chassis_no, delivered_on: null, submitted_on: null, docs: {} }), chassis: p.chassis_no, receipt_no: receipt || null, receipt_by: user.name, received_date: p.received_date } }, { onConflict: 'sync_key' })
      // Tell the SA the bank money is in.
      try {
        const adv = await getAdvisors()
        const sa = adv.short((rec as any).meta?.advisor)
        await notifyAdvisor(sa, `✅ Bank money received for <b>${escHtml(String((rec as any).meta?.customer ?? p.chassis_no))}</b> — RM ${Number(p.amount).toLocaleString('en-MY')}${receipt ? `, receipt ${escHtml(receipt)}` : ''}.`, n => adv.short(n))
      } catch { /* never block the verify */ }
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
