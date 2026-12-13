'use server'

// 🔒 Don't edit — this keeps your robot safe.
// Team & Access actions. EVERY function re-checks on the server that you're an
// Owner or Manager — and that a Manager never touches an Owner. Hiding buttons is
// only cosmetic; these checks are the real lock.

import { revalidatePath } from 'next/cache'
import { supabase } from '@/lib/supabase'
import {
  appBaseUrl, createLinkToken, logActivity, normEmail, requireUser, revokeSessions, validEmail,
  INVITE_DAYS, RESET_HOURS,
} from '@/lib/auth'
import { canManageUser, isRole, ROLE_LABEL, type Role } from '@/lib/roles'

export type AdminResult = { ok: boolean; message: string; link?: string; linkFor?: string }

const admin = () => requireUser(['owner', 'manager'])
const PROTECTED = 'Only an Owner can change an Owner.'

async function getUser(id: number) {
  const { data } = await supabase.from('app_users').select('id,email,name,role,status,password_hash').eq('id', id).maybeSingle()
  return data
}

async function linkUrl(token: string) {
  return `${await appBaseUrl()}/invite/${token}`
}

export async function inviteUser(input: { name: string; email: string; role: string }): Promise<AdminResult> {
  const me = await admin()
  const email = normEmail(input.email)
  const name = String(input.name ?? '').trim().slice(0, 80)
  if (!name) return { ok: false, message: 'Enter their name.' }
  if (!validEmail(email)) return { ok: false, message: 'Enter a valid email.' }
  if (!isRole(input.role)) return { ok: false, message: 'Pick a role.' }
  if (!canManageUser(me.role, input.role)) return { ok: false, message: 'Only an Owner can add another Owner.' }

  const { data: existing } = await supabase.from('app_users').select('id').eq('email', email).maybeSingle()
  if (existing) return { ok: false, message: 'Someone with that email is already on the team. Use "New link" on their row instead.' }

  const { data: user, error } = await supabase
    .from('app_users')
    .insert({ email, name, role: input.role, status: 'invited', invited_by: me.id })
    .select('id,email')
    .single()
  if (error || !user) return { ok: false, message: 'Could not add them: ' + (error?.message ?? 'unknown') }

  const token = await createLinkToken(user.id, 'invite')
  await logActivity(me, 'invite_created', { email, name, role: input.role })
  revalidatePath('/admin')
  return {
    ok: true,
    message: `${name} added as ${ROLE_LABEL[input.role]}. Send them this link — it works once and expires in ${INVITE_DAYS} days.`,
    link: await linkUrl(token),
    linkFor: name,
  }
}

export async function changeRole(userId: number, role: string): Promise<AdminResult> {
  const me = await admin()
  if (userId === me.id) return { ok: false, message: "You can't change your own role." }
  if (!isRole(role)) return { ok: false, message: 'Unknown role.' }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (!canManageUser(me.role, u.role as Role) || !canManageUser(me.role, role)) return { ok: false, message: PROTECTED }
  if (u.role === role) return { ok: true, message: 'No change.' }
  const { error } = await supabase.from('app_users').update({ role }).eq('id', userId)
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'role_changed', { email: u.email, from: u.role, to: role })
  revalidatePath('/admin')
  return { ok: true, message: `${u.name || u.email} is now ${ROLE_LABEL[role]}.` }
}

export async function setDisabled(userId: number, disabled: boolean): Promise<AdminResult> {
  const me = await admin()
  if (userId === me.id) return { ok: false, message: "You can't disable yourself." }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (!canManageUser(me.role, u.role as Role)) return { ok: false, message: PROTECTED }
  const status = disabled ? 'disabled' : u.password_hash ? 'active' : 'invited'
  const { error } = await supabase.from('app_users').update({ status }).eq('id', userId)
  if (error) return { ok: false, message: error.message }
  if (disabled) {
    await revokeSessions(userId)                                                       // logged out everywhere, now
    await supabase.from('app_tokens').delete().eq('user_id', userId).is('used_at', null) // old links stop working
  }
  await logActivity(me, disabled ? 'user_disabled' : 'user_enabled', { email: u.email })
  revalidatePath('/admin')
  return {
    ok: true,
    message: disabled
      ? `${u.name || u.email} is locked out and logged out of every device.`
      : `${u.name || u.email} can log in again.${status === 'invited' ? ' They still need a new invite link.' : ''}`,
  }
}

export async function removeUser(userId: number): Promise<AdminResult> {
  const me = await admin()
  if (userId === me.id) return { ok: false, message: "You can't remove yourself." }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (!canManageUser(me.role, u.role as Role)) return { ok: false, message: PROTECTED }
  const { error } = await supabase.from('app_users').delete().eq('id', userId) // sessions + links cascade
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'user_removed', { email: u.email, name: u.name, role: u.role })
  revalidatePath('/admin')
  return { ok: true, message: `${u.name || u.email} was removed from the team.` }
}

// Invited (never set a password) → fresh invite link. Active → password reset link.
export async function newLink(userId: number): Promise<AdminResult> {
  const me = await admin()
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (!canManageUser(me.role, u.role as Role)) return { ok: false, message: PROTECTED }
  if (u.status === 'disabled') return { ok: false, message: 'Enable this person first.' }
  const kind = u.status === 'invited' ? 'invite' : 'reset'
  const token = await createLinkToken(userId, kind)
  await logActivity(me, kind === 'invite' ? 'invite_resent' : 'reset_link_created', { email: u.email })
  revalidatePath('/admin')
  return {
    ok: true,
    message:
      kind === 'invite'
        ? `New invite link for ${u.name || u.email} (older links stop working). Expires in ${INVITE_DAYS} days.`
        : `Password reset link for ${u.name || u.email}. It works once and expires in ${RESET_HOURS} hours.`,
    link: await linkUrl(token),
    linkFor: u.name || u.email,
  }
}

// Link a team member to their advisor name in the dealer reports, so an Advisor
// sees only their own orders, sales and customers. Empty name = unlink.
export async function setAdvisorName(userId: number, advisorName: string): Promise<AdminResult> {
  const me = await admin()
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (!canManageUser(me.role, u.role as Role) && userId !== me.id) return { ok: false, message: PROTECTED }
  const name = String(advisorName ?? '').trim().slice(0, 120) || null
  const { error } = await supabase.from('app_users').update({ advisor_name: name }).eq('id', userId)
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'advisor_linked', { email: u.email, advisor: name })
  revalidatePath('/admin')
  return { ok: true, message: name ? `${u.name || u.email} is linked to advisor "${name}".` : `${u.name || u.email} is no longer linked to an advisor.` }
}

// Owner only: set the name shown for a team member everywhere in KKH OS
// (sidebar, activity log, approvals, Telegram notices). Empty = use their own name.
export async function setDisplayName(userId: number, displayName: string): Promise<AdminResult> {
  const me = await requireUser(['owner'])
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  const name = String(displayName ?? '').trim().slice(0, 60) || null
  const { error } = await supabase.from('app_users').update({ display_name: name }).eq('id', userId)
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'display_name_set', { email: u.email, display_name: name })
  revalidatePath('/admin')
  return { ok: true, message: name ? `${u.name || u.email} now shows as "${name}".` : `${u.name || u.email} now shows their own name.` }
}
