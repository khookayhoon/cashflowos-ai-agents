import 'server-only'
import { supabase } from './supabase'
import { sendMessage } from './telegram'
import type { Rec } from './records'

// 🆘 SOS — tough discount cases (owner, 16 Dec 2026).
// The SA raises an SOS on a lead with the facts (where the deal came from, which competitor
// undercut us and by how much). Owner / Manager press "Under evaluation" (reported to the bosses),
// then reply with a counter-offer or a decline + reason. The SA is told in the app and on Telegram
// (if they linked their Telegram). Stored in `records`, category 'sos'; one lead can have several.

export type SosStatus = 'open' | 'evaluating' | 'answered'
export type Sos = {
  id: number; lead_id: number; lead_name: string; advisor: string; status: SosStatus; raised_at: string
  source: string | null; area: string | null; first_approach: 'us' | 'competitor' | null
  competitor: string; competitor_brand: string | null; their_discount: number | null; their_otr: number | null; their_freebies: string | null
  our_discount: number | null; model: string | null; variant: string | null; colour: string | null; decide_by: string | null; note: string | null
  proof_path: string | null; proof_name: string | null
  evaluated_at: string | null; evaluated_by: string | null
  reply: { decision: 'counter' | 'decline'; amount: number | null; message: string; by: string; at: string } | null
}

export function toSos(r: Rec): Sos {
  const m = r.meta ?? {}
  const n = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  return {
    id: r.id, lead_id: Number(m.lead_id), lead_name: r.title, advisor: String(m.advisor ?? ''), status: (['open', 'evaluating', 'answered'].includes(r.status) ? r.status : 'open') as SosStatus,
    raised_at: r.created_at, source: m.source ?? null, area: m.area ?? null, first_approach: m.first_approach ?? null,
    competitor: String(m.competitor ?? ''), competitor_brand: m.competitor_brand ?? null, their_discount: n(m.their_discount), their_otr: n(m.their_otr), their_freebies: m.their_freebies ?? null,
    our_discount: n(m.our_discount), model: m.model ?? null, variant: m.variant ?? null, colour: m.colour ?? null, decide_by: m.decide_by ?? null, note: r.notes ?? null,
    proof_path: m.proof_path ?? null, proof_name: m.proof_name ?? null,
    evaluated_at: m.evaluated_at ?? null, evaluated_by: m.evaluated_by ?? null, reply: m.reply ?? null,
  }
}

/** Telegram chat linked to an app user (records category 'tg_link', sync_key 'tg:<email>'). */
export async function telegramFor(email: string): Promise<string | null> {
  const { data } = await supabase.from('records').select('meta').eq('sync_key', `tg:${email.toLowerCase()}`).maybeSingle()
  const id = data?.meta?.chat_id
  return id ? String(id) : null
}

/** Message the SA (by Short Name) on Telegram, if they linked it. Never throws. */
export async function notifyAdvisor(advisorShort: string, text: string, shortOf: (full: string | null) => string) {
  try {
    const { data: users } = await supabase.from('app_users').select('email,advisor_name,role,status').eq('role', 'advisor')
    const u = (users ?? []).find((x: any) => x.status !== 'disabled' && shortOf(x.advisor_name) === advisorShort)
    if (!u) return
    const chat = await telegramFor(u.email)
    if (chat) await sendMessage(chat, text)
  } catch (e: any) {
    console.warn('[KKH] SOS notify failed:', e?.message)
  }
}

/** Tell management (the bot's allowed users, i.e. the Owner) a new SOS came in. Never throws. */
export async function notifyManagement(text: string) {
  const ids = (process.env.TELEGRAM_ALLOWED_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean)
  for (const id of ids) {
    try { await sendMessage(id, text) } catch { /* ignore */ }
  }
}

export const rmText = (n: number | null) => (n == null ? '—' : 'RM ' + Math.round(n).toLocaleString('en-MY'))
export const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
