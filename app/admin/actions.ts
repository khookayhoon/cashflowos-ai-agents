'use server'

// 🔒 Don't edit — this keeps your robot safe.
// Team & Access actions. EVERY function re-checks "is this the Owner?" on the
// server — hiding the Admin tab is only cosmetic, this is the real lock.

import { revalidatePath } from 'next/cache'
import { supabase } from '@/lib/supabase'
import {
  appBaseUrl, createLinkToken, logActivity, normEmail, requireUser, revokeSessions, validEmail,
  INVITE_DAYS, RESET_HOURS,
} from '@/lib/auth'
import { isRole, ROLE_LABEL } from '@/lib/roles'

export type AdminResult = { ok: boolean; message: string; link?: string; linkFor?: string }

const owner = () => requireUser(['owner'])

async function getUser(id: number) {
  const { data } = await supabase.from('app_users').select('id,email,name,role,status,password_hash').eq('id', id).maybeSingle()
  return data
}

async function linkUrl(token: string) {
  return `${await appBaseUrl()}/invite/${token}`
}

export async function inviteUser(input: { name: string; email: string; role: string }): Promise<AdminResult> {
  const me = await owner()
  const email = normEmail(input.email)
  const name = String(input.name ?? '').trim().slice(0, 80)
  if (!name) return { ok: false, message: 'Enter their name.' }
  if (!validEmail(email)) return { ok: false, message: 'Enter a valid email.' }
  if (!isRole(input.role)) return { ok: false, message: 'Pick a role.' }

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
  const me = await owner()
  if (userId === me.id) return { ok: false, message: "You can't change your own role." }
  if (!isRole(role)) return { ok: false, message: 'Unknown role.' }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  if (u.role === role) return { ok: true, message: 'No change.' }
  const { error } = await supabase.from('app_users').update({ role }).eq('id', userId)
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'role_changed', { email: u.email, from: u.role, to: role })
  revalidatePath('/admin')
  return { ok: true, message: `${u.name || u.email} is now ${ROLE_LABEL[role]}.` }
}

export async function setDisabled(userId: number, disabled: boolean): Promise<AdminResult> {
  const me = await owner()
  if (userId === me.id) return { ok: false, message: "You can't disable yourself." }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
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
  const me = await owner()
  if (userId === me.id) return { ok: false, message: "You can't remove yourself." }
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
  const { error } = await supabase.from('app_users').delete().eq('id', userId) // sessions + links cascade
  if (error) return { ok: false, message: error.message }
  await logActivity(me, 'user_removed', { email: u.email, name: u.name, role: u.role })
  revalidatePath('/admin')
  return { ok: true, message: `${u.name || u.email} was removed from the team.` }
}

// Invited (never set a password) → fresh invite link. Active → password reset link.
export async function newLink(userId: number): Promise<AdminResult> {
  const me = await owner()
  const u = await getUser(userId)
  if (!u) return { ok: false, message: 'User not found.' }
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
