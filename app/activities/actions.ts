'use server'

// Activities keyed in from the app (owner's decision, 16 Dec 2026).
//   • saveActivity     — add or edit an activity. Owner / Manager / Executive: any activity.
//                        Advisors: only activities where they are the SA in charge.
//   • setActivityStatus — planned → done / cancelled.
//   • deleteActivity   — Owner / Manager only.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { can } from '@/lib/roles'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { ACTIVITY_STATUSES, isActivityType } from '@/lib/activities'
import { MODEL_GROUPS } from '@/lib/model-defs'

export type ActivityResult = { ok: boolean; message: string }

const clean = (v: FormDataEntryValue | null, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
const money = (s: string) => {
  if (!s) return null
  const n = Number(s.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : NaN
}

async function canEdit(user: Awaited<ReturnType<typeof requireUser>>, id: number | null, sa: string) {
  if (user.role !== 'advisor') return true
  const adv = await getAdvisors()
  const me = adv.short(user.advisor_name)
  if (sa !== me) return false
  if (id == null) return true
  const { data } = await supabase.from('records').select('meta').eq('id', id).eq('category', 'activity').maybeSingle()
  return String(data?.meta?.sa ?? '') === me
}

export async function saveActivity(_prev: ActivityResult | null, form: FormData): Promise<ActivityResult> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const adv = await getAdvisors()
  const idRaw = clean(form.get('id'), 12)
  const id = idRaw ? Number(idRaw) : null
  if (id != null && (!Number.isInteger(id) || id <= 0)) return { ok: false, message: 'Unknown activity.' }

  const name = clean(form.get('name'), 100)
  const type = clean(form.get('type'), 20)
  const date = clean(form.get('date'), 10)
  const end = clean(form.get('end'), 10)
  const place = clean(form.get('place'), 100)
  let sa = clean(form.get('sa'), 40)
  if (user.role === 'advisor') sa = adv.short(user.advisor_name)
  const models = form.getAll('models').map(v => String(v)).filter(v => (MODEL_GROUPS as readonly string[]).includes(v))
  const budget = money(clean(form.get('budget'), 20))
  const cost = money(clean(form.get('cost'), 20))
  const status = clean(form.get('status'), 12) || 'planned'
  const notes = clean(form.get('notes'), 500)

  if (!name) return { ok: false, message: 'Give the activity a name, e.g. “Year-end roadshow — Mydin Melaka”.' }
  if (!isActivityType(type)) return { ok: false, message: 'Choose the activity type.' }
  if (!isDate(date)) return { ok: false, message: 'Pick the start date.' }
  if (end && (!isDate(end) || end < date)) return { ok: false, message: 'The last day must be on or after the start date.' }
  if (sa && !adv.list.some(a => a.short_name === sa)) return { ok: false, message: 'Choose the SA in charge from the list.' }
  if (Number.isNaN(budget) || Number.isNaN(cost)) return { ok: false, message: 'Budget and cost must be numbers in RM, e.g. 1500.' }
  if (!(ACTIVITY_STATUSES as readonly string[]).includes(status)) return { ok: false, message: 'Unknown status.' }
  if (!(await canEdit(user, id, sa))) return { ok: false, message: 'Advisors can only add or change activities they run themselves.' }

  const row = {
    title: name,
    category: 'activity',
    status,
    amount: cost ?? 0,
    due_date: date,
    notes: notes || null,
    meta: { type, end: end || null, place: place || null, sa: sa || null, models, budget, cost, updated_by: user.email },
  }
  const { error } = id == null
    ? await supabase.from('records').insert({ ...row, meta: { ...row.meta, keyed_in_by: user.email } })
    : await supabase.from('records').update(row).eq('id', id).eq('category', 'activity')
  if (error) return { ok: false, message: 'Could not save the activity: ' + error.message }

  await logActivity(user, id == null ? 'activity_added' : 'activity_updated', { name, type, date })
  revalidatePath('/activities')
  revalidatePath('/leads')
  return { ok: true, message: id == null ? `Saved — “${name}” is on the list.` : `Updated “${name}”.` }
}

export async function setActivityStatus(form: FormData): Promise<void> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const id = Number(form.get('id'))
  const status = String(form.get('status') ?? '')
  if (!Number.isInteger(id) || id <= 0 || !(ACTIVITY_STATUSES as readonly string[]).includes(status)) return
  if (user.role === 'advisor') {
    const adv = await getAdvisors()
    const { data } = await supabase.from('records').select('meta').eq('id', id).eq('category', 'activity').maybeSingle()
    if (String(data?.meta?.sa ?? '') !== adv.short(user.advisor_name)) return
  }
  await supabase.from('records').update({ status }).eq('id', id).eq('category', 'activity')
  await logActivity(user, 'activity_status', { id, status })
  revalidatePath('/activities')
}

export async function deleteActivity(form: FormData): Promise<void> {
  const user = await requireUser(['owner', 'manager'])
  if (!can.delete(user.role)) return
  const id = Number(form.get('id'))
  if (!Number.isInteger(id) || id <= 0) return
  await supabase.from('records').delete().eq('id', id).eq('category', 'activity')
  await logActivity(user, 'activity_deleted', { id })
  revalidatePath('/activities')
}
