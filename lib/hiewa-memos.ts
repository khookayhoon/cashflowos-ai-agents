// Hiewa commission / incentive / discount memos (owner, 18 Dec 2026). KKH = outlet M1 (331).
// Rules the owner confirmed (memory: kkh-os-hiewa-memo-rules):
//   • A memo applies to an order taken on/after its "order taken from" date that registers by its
//     deadline. An order that carries into next month uses next month's memo. An order taken BEFORE
//     the month (e.g. Nov) but registered in the month uses the month's first memo + the 40% special note.
//   • Model incentive (A): the step comes from ALL the SA's units in the month (every car counts, even
//     those marked "Incentive: No"); each eligible car earns its model's rate at that step.
//   • Volume incentive (C): tiered per unit in registration order — units 1–4 nothing, 5–6 RM300,
//     7–8 RM600, 9+ RM700. Cars marked "Volume: No" still take a slot but earn nothing.
//   • No loan −RM600, no insurance −RM150 (per memo). "Full Comm" = Comm Rates base for the model.
//   • Not handled (owner's choice): pre-registered / topmark / revised-price units, lateness.
// Add next month's memos to MEMOS when Hiewa sends them.

export type MemoRow = {
  key: string
  label: string
  match: (code: string) => boolean
  discount: number            // compulsory discount to the customer (RM)
  netComm: number | 'full'    // RM, or the Comm Rates base ("Full Comm")
  hp: boolean; ins: boolean; incentive: boolean; volume: boolean
}
export type Memo = {
  ref: string
  date: string               // memo date
  title: string
  orderFrom: string          // order (booking) taken from, YYYY-MM-DD
  regFrom: string; regTo: string // registration period
  rows: MemoRow[]
  noLoan: number; noIns: number   // deductions (RM, positive)
  modelIncentive?: { steps: number[]; rates: { key: string; label: string; match: (code: string) => boolean; rm: number[] }[] } // section A (M1)
  volume?: { from: number; rm: number }[]   // section C (M1 group), tiered per unit
  specialNotePct?: number                   // 40 = 40% of the discount difference for last month's orders
}

const C = (s: string) => s.replace(/\s+/g, '').toUpperCase()
const starts = (...p: string[]) => (code: string) => p.some(x => C(code).startsWith(x))

// Model families by Toyota model code.
const CROSS_V = starts('ZSG10R')
const CROSS_HEV = starts('ZVG10R')
const VIOS_G = starts('NGC102R-EEXHKE')
const VIOS_HEV = starts('NYC100R')
const HILUX_Q3 = starts('GUN125R-DETSXEQ3')
const HILUX_Q4 = starts('GUN125R-DETHXEQ4')
const HILUX_Q5 = starts('GUN126R-DETHXEQ5')
const HILUX_Q6 = starts('GUN126R-DETHXEQ6')
const FORTUNER = starts('GUN156R', 'GUN165R', 'TGN156R')
const YARIS_IMP = (code: string) => /^NSP151R-.*2[EF]$/.test(C(code))   // the new Yaris (suffix 2F / 2E)
const YARIS_ALL = starts('NSP151R')                                          // "Yaris (all models)" = hatchback only, NOT Yaris Cross (owner, 18 Dec 2026)
const VELOZ = starts('W151RE')
const CROSS_ALL = starts('ZSG10R', 'ZVG10R')

const DEC_STEPS = [5, 8, 10, 13] // M1
const DEC_A = [
  { key: 'yaris', label: 'Yaris (all models)', match: YARIS_ALL, rm: [300, 400, 500, 600] },
  { key: 'hilux-q3', label: 'Hilux 2.4E (Q3)', match: HILUX_Q3, rm: [200, 400, 500, 600] },
  { key: 'hilux-q4', label: 'Hilux 2.4V (Q4)', match: HILUX_Q4, rm: [200, 400, 500, 600] },
  { key: 'hilux-q5', label: 'Hilux 2.8 (Q5)', match: HILUX_Q5, rm: [200, 400, 500, 700] },
  { key: 'hilux-q6', label: 'Hilux 2.8 GR-S (Q6)', match: HILUX_Q6, rm: [200, 400, 500, 700] },
  { key: 'veloz', label: 'Veloz', match: VELOZ, rm: [200, 300, 400, 500] },
  { key: 'cross', label: 'Cross (all models)', match: CROSS_ALL, rm: [200, 300, 400, 600] },
]
const DEC_VOLUME = [{ from: 5, rm: 300 }, { from: 7, rm: 600 }, { from: 9, rm: 700 }] // M1 group

export const MEMOS: Memo[] = [
  {
    ref: 'M-SC-01DEC26.01', date: '2026-12-01', title: 'Commission / Incentive / Discount (Dec 2026) — Melaka outlets',
    orderFrom: '2026-12-01', regFrom: '2026-12-01', regTo: '2026-12-31', noLoan: 600, noIns: 150,
    rows: [
      { key: 'cross-v', label: 'Cross V', match: CROSS_V, discount: 3500, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'cross-hev', label: 'Cross HEV / HEV GR-S', match: CROSS_HEV, discount: 3500, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'vios-g', label: 'Vios G', match: VIOS_G, discount: 1000, netComm: 'full', hp: true, ins: true, incentive: true, volume: true },
      { key: 'hilux-q3', label: 'Hilux 2.4E (Q3)', match: HILUX_Q3, discount: 3000, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'hilux-q4', label: 'Hilux 2.4V (Q4)', match: HILUX_Q4, discount: 4000, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'hilux-q5', label: 'Hilux 2.8 (Q5)', match: HILUX_Q5, discount: 4000, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'hilux-q6', label: 'Hilux 2.8 GR-S (Q6)', match: HILUX_Q6, discount: 4000, netComm: 800, hp: true, ins: true, incentive: true, volume: true },
      { key: 'fortuner', label: 'Fortuner', match: FORTUNER, discount: 4000, netComm: 'full', hp: true, ins: true, incentive: false, volume: true },
      { key: 'vios-hev', label: 'Vios HEV', match: VIOS_HEV, discount: 3000, netComm: 1000, hp: false, ins: false, incentive: false, volume: false },
    ],
    modelIncentive: { steps: DEC_STEPS, rates: DEC_A },
    volume: DEC_VOLUME,
    specialNotePct: 40,
  },
  {
    // Two versions were issued under this ref; this one (with Veloz) replaces the one without it.
    ref: 'M-SC-16DEC26', date: '2026-12-16', title: 'Special Discount (Vios HEV, Yaris IMP, Veloz) — all outlets',
    orderFrom: '2026-12-16', regFrom: '2026-12-16', regTo: '2026-12-31', noLoan: 600, noIns: 150,
    rows: [
      { key: 'vios-hev', label: 'Vios HEV', match: VIOS_HEV, discount: 6000, netComm: 500, hp: false, ins: false, incentive: false, volume: false },
      { key: 'yaris-imp', label: 'Yaris IMP', match: YARIS_IMP, discount: 4000, netComm: 500, hp: false, ins: false, incentive: false, volume: false },
      { key: 'veloz', label: 'Veloz', match: VELOZ, discount: 3000, netComm: 800, hp: false, ins: false, incentive: false, volume: false },
    ],
  },
]

/** The month's base memo (the one with sections A / C) for a registration month 'YYYY-MM'. */
export function baseMemoFor(month: string): Memo | null {
  return MEMOS.filter(m => m.regFrom.slice(0, 7) === month && m.modelIncentive).sort((a, b) => a.orderFrom.localeCompare(b.orderFrom))[0] ?? null
}

/** Which memo row governs this car: latest memo of the registration month whose order-from date the
 *  booking meets and which lists the model; an earlier-month booking falls back to the base memo. */
export function memoRowFor(month: string, bookedOn: string | null, code: string | null): { memo: Memo; row: MemoRow | null; carriedIn: boolean } | null {
  const base = baseMemoFor(month)
  if (!base) return null
  const c = code ?? ''
  const booked = bookedOn ?? base.orderFrom
  const carriedIn = booked < base.orderFrom // order taken before this month's memo
  const candidates = MEMOS
    .filter(m => m.regFrom.slice(0, 7) === month && booked >= m.orderFrom && m.rows.some(r => r.match(c)))
    .sort((a, b) => b.orderFrom.localeCompare(a.orderFrom))
  if (candidates.length) return { memo: candidates[0], row: candidates[0].rows.find(r => r.match(c)) ?? null, carriedIn: false }
  // Booked before the month (carried in) or model not in any memo table → base memo, row if listed.
  return { memo: base, row: base.rows.find(r => r.match(c)) ?? null, carriedIn }
}

/** Section A step index for a unit count (−1 = below the first step). */
export function stepIndex(steps: number[], units: number): number {
  let i = -1
  steps.forEach((s, k) => { if (units >= s) i = k })
  return i
}

/** Section C payout for the unit in slot n (1-based), tiered. */
export function volumeRm(tiers: { from: number; rm: number }[], slot: number): number {
  let rm = 0
  for (const t of tiers) if (slot >= t.from) rm = t.rm
  return rm
}
