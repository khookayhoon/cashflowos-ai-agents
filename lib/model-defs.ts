// Dashboard model groups for 2026 — from the "Master Reference" Google Sheet
// (Models tab, "Dashboard Group" column). Client-safe, no secrets.
// A code missing from the sheet is 'Unknown' (flagged, never guessed).
export const MODEL_GROUPS = ['Vios', 'Cross', 'Yaris Cross', 'Hilux', 'Veloz', 'Yaris', 'Others'] as const
export type MainGroup = (typeof MODEL_GROUPS)[number]
export type ModelGroup = MainGroup | 'Unknown'
export const ALL_GROUPS: ModelGroup[] = [...MODEL_GROUPS, 'Unknown']

export const normCode = (modelCode: string | null | undefined) => String(modelCode ?? '').trim().toUpperCase()

// map: full model code → dashboard group (from the model_codes table).
export function groupOf(map: Record<string, ModelGroup>, modelCode: string | null | undefined): ModelGroup {
  const code = normCode(modelCode)
  if (!code) return 'Unknown'
  return map[code] ?? 'Unknown'
}

export const isModelGroup = (v: unknown): v is ModelGroup => typeof v === 'string' && (ALL_GROUPS as string[]).includes(v)
