'use server'

// Leads keyed in from the app, and the monthly lead target per advisor.
//   • addLead       — an advisor keys in a new lead (auto-tagged to them). Owner /
//                     Manager / Executive may key one in for any active advisor.
//   • setLeadTarget — Owner / Manager set an advisor's lead target for a month.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { LEAD_SOURCES, LEAD_STAGES2, LOAN_CHECK, LOST_REASONS, MODEL_CHOICES, OBJECTIONS, PAYMENT, TIMELINE, phoneKey, validPhone, missingFor } from '@/lib/leads'
import { advisorOwns } from '@/lib/dealer/data'

export type LeadResult = { ok: boolean; message: string; duplicate?: boolean }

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
  if (!validPhone(phone)) return { ok: false, message: 'Key in a valid Malaysian mobile number, e.g. 012-345 6789.' }
  if (!model) return { ok: false, message: 'Choose the model the customer is interested in.' }
  if (!source && !form.get('activity_id')) return { ok: false, message: 'Choose where the lead came from (source or activity).' }
  if (source && !(LEAD_SOURCES as readonly string[]).includes(source)) return { ok: false, message: 'Choose where the lead came from.' }
  if (model && !(MODEL_CHOICES as readonly string[]).includes(model)) return { ok: false, message: 'Choose the model from the list.' }
  // Duplicate check by phone — unless the SA ticks "add anyway".
  if (form.get('force') !== '1') {
    const key = phoneKey(phone)
    const { data: same } = await supabase.from('records').select('title,meta,status').eq('category', 'lead')
    const dup = (same ?? []).find((r: any) => phoneKey(r.meta?.phone) === key)
    if (dup) return { ok: false, message: `This phone number is already a lead: ${dup.title} (${dup.meta?.advisor ?? 'no SA'}, ${dup.status}). Tick “Add anyway” if it’s a different person.`, duplicate: true }
  }
  if (!follow || !/^\d{4}-\d{2}-\d{2}$/.test(follow)) return { ok: false, message: 'Every lead needs a follow-up date — pick it from the calendar.' }
  if (!next || next.length < 4) return { ok: false, message: 'Write the next step for the follow-up, e.g. “Call back with Hilux quotation”.' }

  const { error } = await supabase.from('records').insert({
    title: name,
    category: 'lead',
    status: 'new',
    amount: 0,
    due_date: follow || null,
    notes: notes || null,
    meta: { advisor, phone, model: model || null, source: source || null, next: next || null, activity_id, keyed_in_by: user.email, updated_at: new Date().toISOString(),
      follow_log: [{ at: new Date().toISOString(), by: user.name ?? user.email, outcome: 'Lead keyed in' + (notes ? ` — ${notes.slice(0, 120)}` : ''), stage: 'new', next, next_date: follow }] },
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

/** Move a lead along: stage, next follow-up, lost reason, or link the signed order (RCO).
 *  Advisors: their own leads only. Owner / Manager / Executive: any lead. */
export async function updateLead(input: { id: number; stage?: string; next?: string; follow_up?: string; lost_reason?: string; rco_no?: string; outcome?: string }): Promise<LeadResult> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const id = Number(input?.id)
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'Unknown lead.' }
  const { data: lead } = await supabase.from('records').select('id,title,status,meta,due_date').eq('id', id).eq('category', 'lead').maybeSingle()
  if (!lead) return { ok: false, message: 'That lead no longer exists.' }
  const adv = await getAdvisors()
  if (user.role === 'advisor' && String(lead.meta?.advisor ?? '') !== adv.short(user.advisor_name)) return { ok: false, message: 'You can only update your own leads.' }

  const patch: { status?: string; due_date?: string | null; meta: Record<string, any> } = { meta: { ...(lead.meta ?? {}) } }
  const stage = String(input.stage ?? '').trim()
  if (stage) {
    if (!LEAD_STAGES2.some(x => x.key === stage)) return { ok: false, message: 'Unknown stage.' }
    patch.status = stage
    patch.meta.stage_at = { ...(patch.meta.stage_at ?? {}), [stage]: new Date().toISOString() }
    if (stage === 'test_drive' || stage === 'order') patch.meta.test_drive = true
    if (stage === 'lost') {
      const reason = String(input.lost_reason ?? '').trim()
      if (!(LOST_REASONS as readonly string[]).includes(reason)) return { ok: false, message: 'Pick why the lead was lost.' }
      patch.meta.lost_reason = reason
      patch.due_date = null
    }
    if (stage === 'order' && String(input.rco_no ?? '').trim().toUpperCase() === 'PENDING') {
      // Signed today — the RCO shows up after the next STM sync; the SA links it then.
      patch.meta.rco_no = null
      patch.meta.rco_pending = true
      patch.due_date = null
    } else if (stage === 'order') {
      const rco = String(input.rco_no ?? '').trim().toUpperCase()
      if (!/^[A-Z0-9]{6,20}$/.test(rco)) return { ok: false, message: 'Pick the signed order (RCO), or “RCO not in the system yet”.' }
      const { data: o } = await supabase.from('dealer_orders').select('rco_no').eq('rco_no', rco).maybeSingle()
      const { data: s2 } = o ? { data: null } : await supabase.from('dealer_sales').select('rco_no').eq('rco_no', rco).maybeSingle()
      if (!o && !s2) return { ok: false, message: `RCO ${rco} isn’t in the STM / sales exports yet — check the number or sync first.` }
      if (user.role === 'advisor' && !(await advisorOwns(user, { rco_no: rco }))) return { ok: false, message: 'That order belongs to another SA.' }
      patch.meta.rco_no = rco
      patch.meta.rco_pending = false
      patch.due_date = null
    }
  } else if (input.rco_no && String(lead.status) === 'order') {
    // Linking the RCO later, for a lead already marked "Order signed — RCO coming".
    const rco = String(input.rco_no).trim().toUpperCase()
    if (!/^[A-Z0-9]{6,20}$/.test(rco)) return { ok: false, message: 'Pick the signed order (RCO).' }
    const { data: o } = await supabase.from('dealer_orders').select('rco_no').eq('rco_no', rco).maybeSingle()
    const { data: s2 } = o ? { data: null } : await supabase.from('dealer_sales').select('rco_no').eq('rco_no', rco).maybeSingle()
    if (!o && !s2) return { ok: false, message: `RCO ${rco} isn’t in the STM / sales exports yet — sync first.` }
    if (user.role === 'advisor' && !(await advisorOwns(user, { rco_no: rco }))) return { ok: false, message: 'That order belongs to another SA.' }
    patch.meta.rco_no = rco
    patch.meta.rco_pending = false
  }
  if (input.follow_up !== undefined) {
    const f = String(input.follow_up).trim()
    if (f && !/^\d{4}-\d{2}-\d{2}$/.test(f)) return { ok: false, message: 'Pick the follow-up date from the calendar.' }
    patch.due_date = f || null
  }
  if (input.next !== undefined) patch.meta.next = String(input.next).trim().slice(0, 120) || null
  // Rule 2: the facts for the stage must be filled in (incl. the next follow-up for open leads).
  const finalStage = stage || String(lead.status)
  const linkOnly = !stage && !!input.rco_no && input.follow_up === undefined && input.next === undefined
  if (!linkOnly) {
    const merged = { ...lead, status: finalStage, meta: patch.meta, title: lead.title, due_date: patch.due_date !== undefined ? patch.due_date : lead.due_date } as any
    const missing = missingFor(finalStage, merged)
    if (missing.length) return { ok: false, message: `Fill in first: ${missing.join(', ')}.` }
    // Every follow-up records what happened.
    const outcome = String(input.outcome ?? '').trim().slice(0, 300)
    if (outcome.length < 5) return { ok: false, message: 'Write what happened at this follow-up (e.g. “Called — wants quotation for Hilux 2.4V”).' }
    const log = Array.isArray(patch.meta.follow_log) ? patch.meta.follow_log : []
    patch.meta.follow_log = [...log, { at: new Date().toISOString(), by: user.name ?? user.email, outcome, stage: finalStage, next: patch.meta.next ?? null, next_date: merged.due_date ?? null }].slice(-50)
  }
  patch.meta.updated_by = user.email
  patch.meta.updated_at = new Date().toISOString()
  const { error } = await supabase.from('records').update(patch).eq('id', id).eq('category', 'lead')
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'lead_updated', { id, stage: stage || null })
  revalidatePath('/leads')
  revalidatePath('/activities')
  revalidatePath('/')
  return { ok: true, message: 'Saved.' }
}

/** Deal details the SA records to help close the deal (lead.meta.deal). */
export async function saveLeadDeal(input: { id: number; deal: Record<string, string> }): Promise<LeadResult> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const id = Number(input?.id)
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'Unknown lead.' }
  const { data: lead } = await supabase.from('records').select('id,meta').eq('id', id).eq('category', 'lead').maybeSingle()
  if (!lead) return { ok: false, message: 'That lead no longer exists.' }
  const adv = await getAdvisors()
  if (user.role === 'advisor' && String(lead.meta?.advisor ?? '') !== adv.short(user.advisor_name)) return { ok: false, message: 'You can only update your own leads.' }
  const d = input?.deal ?? {}
  const t = (k: string, max = 60) => String(d[k] ?? '').trim().slice(0, max) || null
  const oneOf = (k: string, list: readonly string[]) => { const v = t(k, 20); return v && list.includes(v) ? v : null }
  const date = (k: string) => { const v = t(k, 10); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null }
  const deal = {
    variant: t('variant'), colour: t('colour', 30),
    payment: oneOf('payment', PAYMENT), loan_check: oneOf('loan_check', LOAN_CHECK.map(x => x.key)), bank: t('bank', 30),
    trade_in: t('trade_in', 80), budget: t('budget', 40), timeline: oneOf('timeline', TIMELINE.map(x => x.key)),
    td_date: date('td_date'), quote_date: date('quote_date'),
    objection: t('objection', 40) && (OBJECTIONS as readonly string[]).includes(t('objection', 40)!) ? t('objection', 40) : null,
    objection_note: t('objection_note', 120),
    tss_offered: oneOf('tss_offered', ['yes', 'taken', 'no']),
  }
  const meta: Record<string, any> = { ...(lead.meta ?? {}), deal, updated_by: user.email, updated_at: new Date().toISOString() }
  if (deal.loan_check === 'approved' && lead.meta?.deal?.loan_check !== 'approved') meta.loan_approved_at = new Date().toISOString()
  if (deal.loan_check !== 'approved') meta.loan_approved_at = null
  if (deal.td_date) meta.test_drive = true
  const { error } = await supabase.from('records').update({ meta }).eq('id', id).eq('category', 'lead')
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  await logActivity(user, 'lead_deal_updated', { id })
  revalidatePath('/leads')
  revalidatePath('/activities')
  return { ok: true, message: 'Saved.' }
}

/** Owner / Manager: delete every mock lead and activity (meta.mock = true). Real data is untouched. */
export async function removeMockData(): Promise<void> {
  const user = await requireUser(['owner', 'manager'])
  for (const cat of ['lead', 'activity', 'sos']) {
    await supabase.from('records').delete().eq('category', cat).eq('meta->>mock', 'true')
  }
  await logActivity(user, 'mock_data_removed', {})
  revalidatePath('/leads')
  revalidatePath('/activities')
  revalidatePath('/')
}
