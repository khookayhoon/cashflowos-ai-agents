// Per-advisor KPI fields keyed in on the Advisor KPIs page (shared by server + client; no secrets).
export type SaKpiMetric =
  | 'tss' | 'ssi_outlet' | 'ssi_sa' | 'nps'
  | 'ins_1st' | 'ins_1st_target' | 'ins_sub' | 'ins_sub_target'
  | 'myapps' | 'myapps_target'

// kind 'count' → YTD = sum of months; 'score' → YTD = average of months keyed in.
export const SA_KPI_FIELDS: { key: SaKpiMetric; label: string; kind: 'count' | 'score' }[] = [
  { key: 'tss', label: 'TSS sold', kind: 'count' },
  { key: 'ssi_outlet', label: 'SSI Outlet', kind: 'score' },
  { key: 'ssi_sa', label: 'SSI SA', kind: 'score' },
  { key: 'nps', label: 'NPS', kind: 'score' },
  { key: 'ins_1st', label: '1st Yr renewals', kind: 'count' },
  { key: 'ins_1st_target', label: '1st Yr target', kind: 'count' },
  { key: 'ins_sub', label: 'Sub Yr renewals', kind: 'count' },
  { key: 'ins_sub_target', label: 'Sub Yr target', kind: 'count' },
  { key: 'myapps', label: 'Toyota MyApps', kind: 'count' },
  { key: 'myapps_target', label: 'MyApps target', kind: 'count' },
]
export const SA_KPI_KEYS = new Set<string>(SA_KPI_FIELDS.map(f => f.key))

// TSS target = this share of the advisor's car sales (same period).
export const TSS_SHARE = 0.15
