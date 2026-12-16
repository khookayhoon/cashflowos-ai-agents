// Disbursement steps per financed car (owner, 16 Dec 2026):
//   Registered (Vehicle Sales) → Delivered → Documents submitted to the bank → Disbursed (bank proof verified).
// The SA ticks Delivered, the document checklist and Submitted for their own cars; Owner / Manager /
// Admin verify the bank proof, which marks the bank money received (records 'bank:<chassis>').
// Rules: docs are late 3 days after delivery; a bank is overdue 7 days after submission.
// Stored in records (category 'disb', sync_key 'disb:<chassis>').

export const DOCS = [
  { key: 'lou_invoice', label: 'LoU + invoice' },
  { key: 'voc', label: 'Registration card / VOC' },
  { key: 'cover', label: 'Insurance cover note' },
  { key: 'delivery', label: 'Delivery order / handover form' },
] as const
export type DocKey = (typeof DOCS)[number]['key']
export const DOCS_LATE_DAYS = 3
export const BANK_OVERDUE_DAYS = 7

// no_timer: a special case where Owner / Manager / Executive switched the follow-up timer off (with a reason).
export type DisbStep = { delivered_on: string | null; submitted_on: string | null; docs: Partial<Record<DocKey, boolean>>; no_timer?: { reason: string; by: string; at: string } | null }
export const emptyStep: DisbStep = { delivered_on: null, submitted_on: null, docs: {}, no_timer: null }
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400_000)

/** The SA's follow-up timer: days since delivery (starts when the delivery date is keyed in). */
export const timerDays = (st: DisbStep, today: string) => (st.delivered_on && !st.no_timer ? daysBetween(st.delivered_on, today) : null)
