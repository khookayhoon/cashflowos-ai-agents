'use server'

// Leads keyed in from the app, and the monthly lead target per advisor.
//   • addLead       — an advisor keys in a new lead (auto-tagged to them). Owner /
//                     Manager / Executive may key one in for any active advisor.
//   • setLeadTarget — Owner / Manager set an advisor's lead target for a month.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { LEAD_SOURCES } from '@/lib/leads'

export type LeadResult = { ok: boolean; message: string }

const clean = (v: FormDataEntryValue | null, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function addLead(_prev: LeadResult | null, form: FormData): Promise<LeadResult> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const adv = await getAdvisors()

  // Which advisor owns this lead.
  let advisor: string
  if (user.role === 'advisor') {
    if (!user.advisor_name?.trim()) return { ok: false, message: 'Your account isn’t linked to an advisor name yet — ask the Owner or Manager.' }
    advisor = adv.short(user.advisor_name)
  } else {
    advisor = clean(form.get('advisor'), 40)
    if (!adv.list.some(a => a.active && a.short_name === advisor)) return { ok: false, message: 'Choose which advisor this lead belongs to.' }
  }

  const name = clean(form.get('name'), 80)
  const phone = clean(form.get('phone'), 30).replace(/[^\d+\-\s]/g, '')
  const model = clean(form.get('model'), 40)
  const source = clean(form.get('source'), 30)
  const next = clean(form.get('next'), 120)
  const follow = clean(form.get('follow_up'), 10)
  const notes = clean(form.get('notes'), 500)
  const actRaw = clean(form.get('activity_id'), 12)
  let activity_id: number | null = null
  if (actRaw) {
    const id = Number(actRaw)
    const { data: act } = Number.isInteger(id) ? await supabase.from('records').select('id').eq('id', id).eq('category', 'activity').maybeSingle() : { data: null }
    if (!act) return { ok: false, message: 'That activity no longer exists — pick another one.' }
    activity_id = id
  }

  if (!name) return { ok: false, message: 'Key in the customer’s name.' }
  if (!phone || phone.replace(/\D/g, '').length < 9) return { ok: false, message: 'Key in a valid phone number.' }
  if (source && !(LEAD_SOURCES as readonly string[]).includes(source)) return { ok: false, message: 'Choose where the lead came from.' }
  if (follow && !/^\d{4}-\d{2}-\d{2}$/.test(follow)) return { ok: false, message: 'Pick the follow-up date from the calendar.' }

  const { error } = await supabase.from('records').insert({
    title: name,
    category: 'lead',
    status: 'new',
    amount: 0,
    due_date: follow || null,
    notes: notes || null,
    meta: { advisor, phone, model: model || null, source: source || null, next: next || null, activity_id, keyed_in_by: user.email },
  })
  if (error) return { ok: false, message: 'Could not save the lead: ' + error.message }

  await logActivity(user, 'lead_added', { advisor, name })
  revalidatePath('/')
  revalidatePath('/leads')
  revalidatePath('/activities')
  return { ok: true, message: `Lead saved — ${name} is in ${advisor}’s list.` }
}

export async function setLeadTarget(input: { shortName: string; year: number; month: number; target: string }): Promise<LeadResult> {
  const user = await requireUser(['owner', 'manager'])
  const adv = await getAdvisors()
  const short = String(input?.shortName ?? '').trim()
  if (!adv.list.some(a => a.short_name === short)) return { ok: false, message: 'Unknown advisor.' }
  const year = Number(input?.year), month = Number(input?.month)
  if (!Number.isInteger(year) || year < 2020 || !Number.isInteger(month) || month < 1 || month > 12) return { ok: false, message: 'Bad month.' }

  const raw = String(input?.target ?? '').trim()
  if (raw === '') {
    const { error } = await supabase.from('lead_targets').delete().match({ year, month, short_name: short })
    if (error) return { ok: false, message: 'Could not clear the target: ' + error.message }
  } else {
    const target = Number(raw)
    if (!Number.isInteger(target) || target < 0 || target > 999) return { ok: false, message: 'Key in a whole number, e.g. 30.' }
    const { error } = await supabase.from('lead_targets').upsert(
      { year, month, short_name: short, target, updated_by: user.email, updated_at: new Date().toISOString() },
      { onConflict: 'year,month,short_name' },
    )
    if (error) return { ok: false, message: 'Could not save the target: ' + error.message }
  }
  await logActivity(user, 'lead_target_set', { short, year, month, target: raw || null })
  revalidatePath('/')
  revalidatePath('/targets')
  return { ok: true, message: 'Saved.' }
}
