// 👉 WHO CAN SEE WHAT. One table drives the sidebar, the phone bar, and the
//    page lock in proxy.ts — change access here and every place follows.
//    (Safe to import from client components: no secrets in this file.)

export const ROLES = ['owner', 'manager', 'staff', 'viewer'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  manager: 'Manager',
  staff: 'Staff',
  viewer: 'Viewer',
}

export const ROLE_BLURB: Record<Role, string> = {
  owner: 'Everything, including Admin',
  manager: 'All tabs + approve money actions (no Admin)',
  staff: 'Leads, Customers, Content, Tasks, Vault — add & edit, no money',
  viewer: 'Dashboard only, read-only',
}

const ALL: Role[] = ['owner', 'manager', 'staff', 'viewer']
const OM: Role[] = ['owner', 'manager']
const OMS: Role[] = ['owner', 'manager', 'staff']

// First path segment → roles allowed to open it.
const PAGE_ACCESS: Record<string, Role[]> = {
  '/': ALL,
  '/cash-in': OM,
  '/cash-out': OM,
  '/leads': OMS,
  '/customers': OMS,
  '/content': OMS,
  '/tasks': OMS,
  '/vault': OMS,
  '/approvals': OM,
  '/employees': OM,
  '/admin': ['owner'],
}

export function canOpen(role: Role, pathname: string): boolean {
  const seg = '/' + (pathname.split('/')[1] ?? '')
  const allowed = PAGE_ACCESS[seg]
  if (!allowed) return true // unknown page → Next shows its own 404
  return allowed.includes(role)
}

// Actions (checked again on the server inside every action).
export const can = {
  approve: (r: Role) => OM.includes(r),          // approve / reject money actions
  seeMoney: (r: Role) => r !== 'staff',          // money totals on the Dashboard
  edit: (r: Role) => OMS.includes(r),            // add & edit items in allowed tabs
  delete: (r: Role) => OM.includes(r),           // delete items
  admin: (r: Role) => r === 'owner',             // manage users
}

export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v)
