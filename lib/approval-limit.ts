import 'server-only'
import { supabase } from './supabase'
import { can, EXEC_APPROVAL_LIMIT, type Role } from './roles'
import { rm } from './records'

// 🔒 Don't edit — this keeps your robot safe.
// Who may decide (approve OR reject) a waiting action.
//   • Owner / Manager → anything.
//   • Executive       → non-money actions, and MONEY actions up to RM EXEC_APPROVAL_LIMIT.
//   • Advisor         → nothing.
// If a money action's amount can't be worked out, it counts as OVER the limit (fail closed).

// Agents whose actions move or record money.
const MONEY_AGENTS = new Set(['vault', 'expense', 'log-cash-in', 'mark-paid'])

// Agents only an Owner or Manager may decide (the owner's rule for Booking Follow-up).
const OWNER_MANAGER_AGENTS = new Set(['booking-followup'])

export type Decision = { ok: true } | { ok: false; reason: string }

export async function actionAmount(row: { agent_key: string; payload: any }): Promise<number | null> {
  const p = row.payload ?? {}
  const direct = Number(p.amount)
  if (Number.isFinite(direct) && direct >= 0 && p.amount !== null && p.amount !== '') return direct
  const recordId = p.record_id ?? p.row_id
  if (recordId != null) {
    const { data } = await supabase.from('records').select('amount').eq('id', recordId).maybeSingle()
    const n = Number(data?.amount)
    if (data && Number.isFinite(n)) return n
  }
  return null
}

export async function canDecide(role: Role, row: { agent_key: string; payload: any }): Promise<Decision> {
  if (can.approveAnyAmount(role)) return { ok: true }
  if (OWNER_MANAGER_AGENTS.has(row.agent_key)) return { ok: false, reason: 'Only an Owner or Manager can decide booking follow-ups.' }
  if (!can.approve(role)) return { ok: false, reason: "You don't have permission to approve actions." }
  if (!MONEY_AGENTS.has(row.agent_key)) return { ok: true }
  const amount = await actionAmount(row)
  if (amount === null) return { ok: false, reason: 'Amount unclear — needs an Owner or Manager.' }
  if (amount > EXEC_APPROVAL_LIMIT) {
    return { ok: false, reason: `${rm(amount)} is over your RM ${EXEC_APPROVAL_LIMIT} limit — needs an Owner or Manager.` }
  }
  return { ok: true }
}
