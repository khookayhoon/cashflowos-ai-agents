'use server'

// Commission tab actions.
//   • saveCommInput — the SA keys in, per car: discount given (RM), rough insurance commission (RM),
//                     accessories sold. Advisors: own cars only. Owner / Manager may correct any.
//   • deleteMemo    — Owner / Manager remove a memo (and its file).
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { advisorOwns } from '@/lib/dealer/data'

export type CommResult = { ok: boolean; message: string }

const money = (v: unknown) => {
  const s = String(v ?? '').trim()
  if (!s) return null
  const n = Number(s.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : NaN
}

export async function saveCommInput(input: { key: string; discount: string; ins_comm: string; accessories: boolean }): Promise<CommResult> {
  const user = await requireUser(['owner', 'manager', 'advisor'])
  const key = String(input?.key ?? '').trim().toUpperCase().slice(0, 40)
  if (!/^(CH:)?[A-Z0-9-]{5,}$/.test(key)) return { ok: false, message: 'Unknown car.' }
  const discount = money(input.discount), ins_comm = money(input.ins_comm)
  if (Number.isNaN(discount) || Number.isNaN(ins_comm)) return { ok: false, message: 'Key in RM amounts as numbers, e.g. 1500.' }
  if (user.role === 'advisor') {
    const ref = key.startsWith('CH:') ? { chassis_no: key.slice(3) } : { rco_no: key }
    if (!(await advisorOwns(user, ref))) return { ok: false, message: 'You can only key in your own cars.' }
  }
  const { error } = await supabase.from('records').upsert({
    sync_key: `comm_input:${key}`, category: 'comm_input', title: key, status: 'active', amount: 0,
    meta: { discount, ins_comm, accessories: !!input.accessories, updated_by: user.email, updated_at: new Date().toISOString() },
  }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'comm_input', { key, discount, ins_comm, accessories: !!input.accessories })
  revalidatePath('/commission')
  return { ok: true, message: 'Saved.' }
}

export async function deleteMemo(form: FormData): Promise<void> {
  const user = await requireUser(['owner', 'manager'])
  const id = Number(form.get('id'))
  if (!Number.isInteger(id) || id <= 0) return
  const { data } = await supabase.from('records').select('meta').eq('id', id).eq('category', 'comm_memo').maybeSingle()
  if (!data) return
  await supabase.from('records').delete().eq('id', id).eq('category', 'comm_memo')
  if (data.meta?.file_path) await supabase.storage.from('vault').remove([String(data.meta.file_path)])
  await logActivity(user, 'comm_memo_deleted', { id })
  revalidatePath('/commission')
}
