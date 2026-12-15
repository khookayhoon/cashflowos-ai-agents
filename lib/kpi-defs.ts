// KPI scorecard definitions — shared by the Dashboard (server) and the KPI
// Targets form (client). No secrets here.
//
// Targets come from the "Targets & Commitments" Google Sheet (Outlet tab).
//   kind 'count' → monthly targets; YTD target = sum of months Jan..this month;
//                  YTD actual = sum of monthly actuals; gap shown as % of target.
//   kind 'score' → one yearly target score; actual = latest month + YTD average;
//                  gap shown in points.

export type KpiKind = 'count' | 'score'
export type KpiDef = { key: string; label: string; short: string; kind: KpiKind; unit: string; source: string }

export const KPIS: KpiDef[] = [
  { key: 'oap_sales', label: 'YTD Sales vs Target (monthly commits)', short: 'Sales vs target', kind: 'count', unit: 'units', source: 'Counted live from the Vehicle Sales export' },
  { key: 'tss', label: 'TSS (Toyota Service Savers)', short: 'TSS', kind: 'count', unit: 'packages', source: 'Sales-team TSS from the prepaid report in Drive (car registered the same year)' },
  { key: 'outlet_ssi', label: 'Outlet SSI', short: 'Outlet SSI', kind: 'score', unit: 'points', source: 'Toyota SSI export in Drive' },
  { key: 'sa_ssi', label: 'SA SSI', short: 'SA SSI', kind: 'score', unit: 'points', source: 'Toyota SSI export in Drive' },
  { key: 'outlet_nps', label: 'Outlet NPS', short: 'Outlet NPS', kind: 'score', unit: 'points', source: 'Toyota SSI export in Drive' },
  { key: 'ins_1st', label: '1st Year Insurance Renewal', short: '1st-yr renewal', kind: 'count', unit: 'policies', source: 'Insurance export in Drive' },
  { key: 'ins_sub', label: 'Subsequent Year Insurance Renewal', short: 'Sub-yr renewal', kind: 'count', unit: 'policies', source: 'Insurance export in Drive' },
]

export const KPI_KEYS = new Set(KPIS.map(k => k.key))
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
