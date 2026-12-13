// One date format everywhere in KKH OS (owner's choice, 13 Dec 2026): DD/MM/YY.
// Plain functions — safe in server and client components.

/** 'YYYY-MM-DD…' (or a full ISO timestamp, read as its date part) → 'DD/MM/YY'. */
export function dmy(d: string | null | undefined): string {
  if (!d) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d)
  if (!m) return d
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`
}

/** A moment in time (ISO timestamp) → 'DD/MM/YY h:mm am' in Malaysia time. */
export function dmyTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const my = new Date(t + 8 * 3600_000)
  const p = (n: number) => String(n).padStart(2, '0')
  const h = my.getUTCHours()
  return `${p(my.getUTCDate())}/${p(my.getUTCMonth() + 1)}/${String(my.getUTCFullYear()).slice(2)} ${h % 12 || 12}:${p(my.getUTCMinutes())} ${h < 12 ? 'am' : 'pm'}`
}
