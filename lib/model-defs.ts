// The 5 main models for 2026 + Others (client-safe, no secrets).
// Mapping from model codes lives in the model_groups table (Owner edits it on
// the KPI Targets page); any code not mapped counts as 'Others'.
export const MODEL_GROUPS = ['Vios', 'Yaris', 'Cross', 'Hilux', 'Veloz', 'Others'] as const
export type ModelGroup = (typeof MODEL_GROUPS)[number]

// Model-code family = text before the first '-' (e.g. 'NGC102R-EEXHKE1D' → 'NGC102R').
export const codePrefix = (modelCode: string | null | undefined) => String(modelCode ?? '').split('-')[0].trim().toUpperCase()

export function groupOf(map: Record<string, ModelGroup>, modelCode: string | null | undefined): ModelGroup {
  return map[codePrefix(modelCode)] ?? 'Others'
}

export const isModelGroup = (v: unknown): v is ModelGroup => typeof v === 'string' && (MODEL_GROUPS as readonly string[]).includes(v)
