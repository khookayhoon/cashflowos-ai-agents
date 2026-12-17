import 'server-only'
// Parking / Parked orders (owner, 17 Dec 2026) — Orders tab › Status:
//   • Parking = OUR booking registered at another outlet. Not a Toyota sale for us, but it IS an SA sale
//     (Hiewa target, SA board, commission). It may vanish from our STM, so when the Owner/Manager sets
//     "Parking" we keep a copy in records ('park_out:<RCO>'); when they later set "Registered" the copy
//     gets registered_on = that day and the car counts as an SA sale in that month.
//   • Parked = ANOTHER outlet's booking registered under our outlet to boost Toyota sales. It shows in our
//     Sales Register: counts toward the Toyota target only — not Hiewa target, SA board or commission.
//     Kept as 'park_in:<RCO>' so it stays "parked" after the Status is changed to Registered.
import { supabase } from './supabase'

export type ParkOut = {
  rco_no: string
  advisor_name: string | null
  model_code: string | null
  customer_name: string | null
  rco_date: string | null
  matched_chassis: string | null
  set_on: string
  registered_on: string | null
}

const up = (s: unknown) => String(s ?? '').trim().toUpperCase()

/** Our bookings parked at another outlet (registered or still in progress). */
export async function getParkedOut(): Promise<ParkOut[]> {
  const { data } = await supabase.from('records').select('meta').eq('category', 'park_out').limit(5000)
  return (data ?? []).map(r => r.meta as ParkOut).filter(m => m?.rco_no)
}

/** Booking numbers (upper-case) that other outlets parked with us ('park_in:<RCO>', kept after Registered). */
export async function getParkedInRcos(): Promise<Set<string>> {
  const { data } = await supabase.from('records').select('meta').eq('category', 'park_in').limit(5000)
  return new Set((data ?? []).map(r => up(r.meta?.rco_no)).filter(Boolean))
}

export async function getParkInfo() {
  const [out, parkedIn] = await Promise.all([getParkedOut(), getParkedInRcos()])
  return { out, parkedIn, isParkedIn: (rco: string | null | undefined) => !!rco && parkedIn.has(up(rco)) }
}
