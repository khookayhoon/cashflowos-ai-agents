import 'server-only'
import { supabase } from '@/lib/supabase'

// The car-sales funnel shown on the Dashboard, in the morning brief and by the bot:
//   Open bookings → Car matched → Invoiced (this month) → Registered (this month)
// Optional advisorName limits it to one advisor's own orders and sales.

export type FunnelStage = { label: string; value: number; cls: string; hint?: string }
export type CarFunnel = { stages: FunnelStage[]; month: string }

// Today's month in Malaysia time, as 'YYYY-MM'.
export function monthMY(d = new Date()): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 7)
}

async function count(table: string, apply: (q: any) => any): Promise<number> {
  const { count: n, error } = await apply(supabase.from(table).select('*', { count: 'exact', head: true }))
  if (error) return 0
  return n ?? 0
}

export async function getCarFunnel(advisorName?: string | null): Promise<CarFunnel> {
  const month = monthMY()
  const start = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const next = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)).toISOString().slice(0, 10)
  const byAdvisor = (q: any) => (advisorName ? q.ilike('advisor_name', advisorName) : q)

  const [booked, matched, invoiced, registered] = await Promise.all([
    count('dealer_orders', q => byAdvisor(q.eq('active', true))),
    count('dealer_orders', q => byAdvisor(q.eq('active', true).not('matched_chassis', 'is', null))),
    count('dealer_sales', q => byAdvisor(q.gte('invoice_date', start).lt('invoice_date', next))),
    count('dealer_sales', q => byAdvisor(q.gte('reg_date', start).lt('reg_date', next))),
  ])
  return {
    month,
    stages: [
      { label: 'Open bookings', value: booked, cls: 'views', hint: 'RCO not yet invoiced' },
      { label: 'Car matched', value: matched, cls: 'leads', hint: 'chassis assigned' },
      { label: 'Invoiced', value: invoiced, cls: 'closed', hint: 'this month' },
      { label: 'Registered', value: registered, cls: 'appts', hint: 'this month' },
    ],
  }
}
