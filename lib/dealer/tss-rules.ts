// TSS (Toyota Service Savers) ownership rules — agreed with the Owner, 15 Dec 2026.
//
//  • A package belongs to the TEAM of whoever issued it (the report's "OR Issued By"):
//      – Sales team  = every sales advisor in the Master Reference sheet, plus the
//                      sales staff listed below (they aren't advisors but sell TSS)
//      – Service team = everyone else (Service / Aftersales counter)
//    A blank issuer on a car we sold = bought together with the car → Sales, credited to
//    the advisor who sold the car.
//    So a car our advisor sold in May whose TSS was bought at Service in October is a
//    Service case; a car bought at another dealer whose TSS our advisor sold is a Sales case.
//  • A Sales-team package counts toward a year only when the car was REGISTERED in that
//    same year (report's Reg Year, cross-checked with our own sales record when we sold
//    the car). Service-team packages always count for Service — on older cars they are
//    ordinary service cases.
//  • A Sales package counts in the month the CAR was registered (TSS bought in December on a
//    car registered in November counts for November). Service packages use the paid date.
//  • TSS ratio = Sales-team TSS ÷ cars sold by registration date (YTD / MTD, by model, by advisor).
//
// Pure module (no server imports) so the sync and the pages can both use it.

/** Sales staff who are not in the advisor list but whose TSS counts for the Sales team.
 *  They key in receipts for advisors, so a package on a car one of our advisors sold is
 *  credited to that advisor (keyed_by keeps who entered it); on a car from another
 *  dealer the credit stays with the staff member. */
export const SALES_TEAM_EXTRA = [
  'Mohd Shahriman Mohd Sidek',
  'Khoo Kay Hoon',
  'Mohd Nazren Bin Md Akhir',
  'Tan Wan Shin',
]

const key = (s: string | null | undefined) => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
const EXTRA = new Set(SALES_TEAM_EXTRA.map(key))

export const isSalesTeamExtra = (name: string | null | undefined) => EXTRA.has(key(name))

export type TssTeam = 'sales' | 'service'
export type TssFlag = 'reg_year_other' | 'reg_year_unknown' | 'reg_no_mismatch'

export const TSS_FLAG_LABEL: Record<TssFlag, string> = {
  reg_year_other: 'registered in another year',
  reg_year_unknown: 'registration year unknown',
  reg_no_mismatch: 'reg no. differs from our sales record',
}
