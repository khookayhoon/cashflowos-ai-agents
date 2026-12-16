import 'server-only'
import { supabase } from '@/lib/supabase'

// The file-naming "agent" (owner, 16 Dec 2026): LoU / cash proofs are renamed from the order so the
// Owner can forward them to the Hiewa WhatsApp group as-is:
//   M1 <FIRST WORD OF CUSTOMER, CAPITALS> <Variant without spaces> <Colour> <Accy>[ CASH BUYER]
//   e.g. "M1 LIM ViosG 1D4 KB"  ·  "M1 LIM ViosG 1D4 KB CASH BUYER"
// M1 = our outlet's fixed code. Variant comes from Master Reference › Models (model code → Variant).

export const OUTLET_FILE_CODE = 'M1'
export const CASH_FINANCE = 'CASH BUYER'

const clean = (s: unknown) => String(s ?? '').replace(/^="?|"$/g, '').replace(/"/g, '').trim()

export async function variantOf(modelCode: string | null): Promise<string | null> {
  if (!modelCode) return null
  const { data } = await supabase.from('model_codes').select('variant').eq('model_code', modelCode.trim().toUpperCase()).maybeSingle()
  return data?.variant ?? null
}

export function orderFileName(o: { customer_name: string | null; variant: string | null; model_code: string | null; colour: string | null; accy: string | null }, cash: boolean): string {
  const first = clean(o.customer_name).split(/\s+/)[0]?.toUpperCase() || 'CUSTOMER'
  const variant = clean(o.variant || o.model_code).replace(/\s+/g, '')
  const parts = [OUTLET_FILE_CODE, first, variant, clean(o.colour).toUpperCase(), clean(o.accy).toUpperCase()].filter(Boolean)
  if (cash) parts.push(CASH_FINANCE)
  return parts.join(' ').replace(/[\/:*?"<>|]/g, '')
}
