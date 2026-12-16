'use server'

// SOS actions: Owner / Manager mark a case "Under evaluation" and reply (counter-offer or decline);
// any user links their Telegram so the bot can tell them about SOS replies.
import { revalidatePath } from 'next/cache'
import { requireUser, logActivity } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getAdvisors } from '@/lib/advisors'
import { notifyAdvisor, rmText, escHtml } from '@/lib/sos'

export type SosResult = { ok: boolean; message: string }

export async function evaluateSos(id: number): Promise<SosResult> {
  const user = await requireUser(['owner', 'manager'])
  const { data: c } = await supabase.from('records').select('id,title,status,meta').eq('id', id).eq('category', 'sos').maybeSingle()
  if (!c) return { ok: false, message: 'Case not found.' }
  if (c.status === 'answered') return { ok: false, message: 'Already answered.' }
  const meta = { ...c.meta, evaluated_at: new Date().toISOString(), evaluated_by: user.name ?? user.email }
  const { error } = await supabase.from('records').update({ status: 'evaluating', meta }).eq('id', id)
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  const adv = await getAdvisors()
  await notifyAdvisor(String(c.meta?.advisor ?? ''), `🆘 Your SOS for <b>${escHtml(c.title)}</b> is being evaluated and has been reported to the bosses. You'll get a reply with a reason or counter-offer.`, n => adv.short(n))
  await logActivity(user, 'sos_evaluating', { id })
  revalidatePath('/leads')
  return { ok: true, message: 'Marked as under evaluation — the SA has been told.' }
}

export async function replySos(input: { id: number; decision: string; amount: string; message: string }): Promise<SosResult> {
  const user = await requireUser(['owner', 'manager'])
  const id = Number(input?.id)
  const decision = input?.decision === 'decline' ? 'decline' : input?.decision === 'counter' ? 'counter' : null
  const message = String(input?.message ?? '').trim().slice(0, 500)
  const amtRaw = String(input?.amount ?? '').replace(/[^\d.]/g, '')
  const amount = amtRaw ? Number(amtRaw) : null
  if (!decision) return { ok: false, message: 'Choose counter-offer or decline.' }
  if (decision === 'counter' && (amount == null || !Number.isFinite(amount) || amount <= 0)) return { ok: false, message: 'Key in the approved discount (RM) for the counter-offer.' }
  if (message.length < 5) return { ok: false, message: decision === 'decline' ? 'Write the reason for declining.' : 'Write the counter-offer details for the SA (package, conditions).' }
  const { data: c } = await supabase.from('records').select('id,title,meta').eq('id', id).eq('category', 'sos').maybeSingle()
  if (!c) return { ok: false, message: 'Case not found.' }
  const reply = { decision, amount: decision === 'counter' ? amount : null, message, by: user.name ?? user.email, at: new Date().toISOString() }
  const meta = { ...c.meta, reply, evaluated_at: c.meta?.evaluated_at ?? reply.at, evaluated_by: c.meta?.evaluated_by ?? reply.by }
  const { error } = await supabase.from('records').update({ status: 'answered', meta }).eq('id', id)
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  // Also note it in the lead's follow-up history.
  const { data: lead } = await supabase.from('records').select('meta,status,due_date').eq('id', c.meta?.lead_id).eq('category', 'lead').maybeSingle()
  if (lead) {
    const log = Array.isArray(lead.meta?.follow_log) ? lead.meta.follow_log : []
    const line = decision === 'counter' ? `SOS reply: counter-offer ${rmText(amount)} — ${message}` : `SOS reply: declined — ${message}`
    await supabase.from('records').update({ meta: { ...lead.meta, follow_log: [...log, { at: reply.at, by: reply.by, outcome: line, stage: lead.status, next: lead.meta?.next ?? null, next_date: lead.due_date ?? null }].slice(-50) } }).eq('id', c.meta?.lead_id)
  }
  const adv = await getAdvisors()
  await notifyAdvisor(String(c.meta?.advisor ?? ''), decision === 'counter'
    ? `✅ SOS reply for <b>${escHtml(c.title)}</b>: counter-offer approved — <b>${rmText(amount)}</b>.\n${escHtml(message)}`
    : `❌ SOS reply for <b>${escHtml(c.title)}</b>: declined.\nReason: ${escHtml(message)}`, n => adv.short(n))
  await logActivity(user, 'sos_replied', { id, decision, amount })
  revalidatePath('/leads')
  revalidatePath('/')
  return { ok: true, message: 'Reply sent to the SA.' }
}

/** Link the logged-in user's Telegram chat id (the bot tells them their id when they message it). */
export async function linkTelegram(chatId: string): Promise<SosResult> {
  const user = await requireUser(['owner', 'manager', 'executive', 'advisor'])
  const id = String(chatId ?? '').trim()
  if (id && !/^-?\d{5,15}$/.test(id)) return { ok: false, message: 'That doesn’t look like a Telegram id — it is a number, e.g. 123456789.' }
  if (!id) {
    await supabase.from('records').delete().eq('sync_key', `tg:${user.email.toLowerCase()}`)
    revalidatePath('/leads')
    return { ok: true, message: 'Telegram unlinked.' }
  }
  const { error } = await supabase.from('records').upsert({ sync_key: `tg:${user.email.toLowerCase()}`, category: 'tg_link', title: user.name ?? user.email, status: 'active', amount: 0, meta: { chat_id: id, email: user.email } }, { onConflict: 'sync_key' })
  if (error) return { ok: false, message: 'Could not save: ' + error.message }
  revalidatePath('/leads')
  revalidatePath('/cash-in')
  return { ok: true, message: 'Telegram linked — alerts will come to you there too.' }
}
