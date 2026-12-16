// Shared shapes for the dealer data imported from the Toyota/UMW portal exports.
// One table per export (see supabase/dealer.sql). Dates are 'YYYY-MM-DD' strings
// in Malaysia local time (never JS Date objects — avoids timezone shifts).
// Customer data is NAME ONLY by owner decision (no phone, email, address, IC, birth date, race).

export type DealerSale = {
  chassis_no: string            // primary key — joins Vehicle Sales ↔ Sales Register
  invoice_no: string | null     // e.g. 331V00xxxx (from Sales Register)
  invoice_date: string | null
  model_code: string | null
  colour: string | null
  reg_no: string | null
  reg_date: string | null
  rco_no: string | null
  rco_date: string | null       // booking (RCO) date, from Sales Register col 21
  customer_ref: string | null   // dealer system customer ID — internal link only, never shown
  customer_name: string | null
  advisor_code: string | null   // e.g. 11000475, OFF331
  advisor_name: string | null   // staff name (from Sales Register id→name)
  invoice_amount: number | null
  hp_amount: number | null      // bank loan = expected bank disbursement (0 = cash buyer)
  bank_code: string | null      // e.g. PBB, MIB (null for cash buyers)
}

export type DealerOrder = {
  rco_no: string                // primary key
  rco_date: string | null
  ap_date: string | null
  fdp_seq: string | null
  model_code: string | null
  matched_chassis: string | null
  ext_colour: string | null
  int_colour: string | null
  opt_accy: string | null       // optional accessories code (last part of 'Accessories')
  model_year: number | null
  advisor_name: string | null
  customer_name: string | null
  order_status: string | null   // e.g. 'Pending Loan Invoiceable'
  down_payment: boolean | null  // Y/N flags from the export
  e_drafter: boolean | null
  e_excise: boolean | null
  trade_in: boolean | null
  jpj_reg: boolean | null
  di_date: string | null
  rco_aging_days: number | null
  match_aging_days: number | null // days since a chassis was matched (STM "Match Aging")
}

export type DealerStock = {
  stock_key: string             // chassis_no, or 'FDP:<fdp_month>:<fdp_seq>' when no chassis yet
  stock_type: string | null     // STOCK | IN_TRANSIT | FDP
  fdp_month: string | null
  fdp_seq: string | null
  ap_date: string | null
  sdp_date: string | null
  di_date: string | null
  outlet_receipt_date: string | null
  model_code: string | null
  chassis_no: string | null
  engine_no: string | null
  ext_colour: string | null
  int_colour: string | null
  opt_accy: string | null
  model_year: number | null
  rco_no: string | null         // set = tagged to a customer booking; null = free stock (FFS)
}

export type DealerAllocation = {
  alloc_key: string             // '<fdp_type>:<fdp_seq>:<allocation_plan_date>:<chassis or ->'
  fdp_type: string | null       // FDP | SWAP_OUT | SWAP_IN | IN_TRANSIT | STOCK
  fdp_seq: string | null
  allocation_plan_date: string | null
  allocation_date: string | null
  payment_due_date: string | null
  sdp_date: string | null
  di_date: string | null
  model_code: string | null
  chassis_no: string | null
  colour: string | null
  rco_no: string | null
  reserved: boolean | null
  remarks: string | null
  opt_accy: string | null
}

// Parsed result of the Sales Register (joined into DealerSale by chassis_no).
export type RegisterRow = {
  chassis_no: string
  invoice_no: string | null
  invoice_date: string | null
  rco_date: string | null
  customer_ref: string | null
  customer_name: string | null
  advisor_code: string | null
  advisor_name: string | null
  model_code: string | null
  reg_no: string | null
  bank_code: string | null
  invoice_total: number | null
}

export type DealerFileKind = 'vehicle_sales' | 'sales_register' | 'stm_outstanding' | 'total_stock' | 'fdp_details' | 'tss_packages' | 'ssi_survey'

/** One Toyota Sales SSI survey response (customer contact details are never kept). */
export type SsiResponse = {
  record_id: string
  recorded_at: string | null // survey answered (Malaysia date)
  reg_date: string | null    // vehicle registration date — the month a survey counts in
  txn_date: string | null
  txn_no: string | null
  reg_no: string | null
  vin: string | null
  model_series: string | null
  survey_type: string | null
  outlet_code: string | null
  staff_id: string | null
  staff_name: string | null
  customer_name: string | null
  ssi: number | null         // Toyota 'SSI Scoring' 0-100
  sa: number | null          // Toyota 'SA Scoring' 0-100
  nps: number | null         // Q2 0-10
  nps_group: string | null   // Promoter / Passive / Detractor
  answers: Record<string, string | null> // q1, q3..q8: Yes / Partially / No / Not applicable
  comment: string | null
  comment_en: string | null
  sentiment: string | null
  topics: string | null
  bad_data: string | null
  appeal: string | null
}

/** One TSS (Toyota Service Savers) prepaid service package from the portal's prepaid report. */
export type TssPackage = {
  key: string
  or_date: string
  or_no: string | null
  customer_name: string | null
  model: string | null
  model_code: string | null
  reg_no: string | null
  reg_year: number | null
  chassis_no: string
  amount: number
  issued_by_id: string | null
  issued_by_name: string | null
  payment_type: string | null
  valid_from: string | null
  valid_till: string | null
}

export const PROOF_KINDS = ['booking_fee', 'down_payment', 'insurance_1st', 'insurance_renewal', 'bank_disbursement'] as const
export type ProofKind = (typeof PROOF_KINDS)[number]
export const PROOF_LABEL: Record<ProofKind, string> = {
  booking_fee: 'Booking fee',
  down_payment: 'Down payment',
  insurance_1st: 'Insurance (1st year)',
  insurance_renewal: 'Insurance renewal',
  bank_disbursement: 'Disbursement slip',
}

// Bank disbursements for cars invoiced BEFORE this date are treated as already
// received (owner decision); later ones wait for a verified proof.
export const DISBURSEMENT_CUTOFF = '2026-12-01'
