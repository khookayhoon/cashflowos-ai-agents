// 👉 WHO CAN SEE WHAT. One table drives the sidebar, the phone bar, and the
//    page lock in proxy.ts — change access here and every place follows.
//    (Safe to import from client components: no secrets in this file.)

export const ROLES = ['owner', 'manager', 'executive', 'advisor', 'admin'] as const
export type Role = (typeof ROLES)[number]

// Executives may approve/reject MONEY actions up to this amount (RM). Above it,
// only an Owner or Manager can decide. Checked on the server in app/approvals/actions.ts.
export const EXEC_APPROVAL_LIMIT = 200

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  manager: 'Manager',
  executive: 'Executive',
  advisor: 'Advisor',
  admin: 'Admin',
}

export const ROLE_BLURB: Record<Role, string> = {
  owner: 'Everything, including Team & Access. Protected — Managers can’t change an Owner.',
  manager: 'Everything, including Team & Access (can’t change Owners).',
  executive: `All tabs except Team & Access + approve money actions up to RM ${EXEC_APPROVAL_LIMIT}`,
  advisor: 'Dashboard (funnel only), Leads, Customers, Tasks, own Orders & Sales, all Stock; uploads payment proofs',
  admin: 'Sales + Cash In + Advisor KPIs; checks bank/card transactions and marks payment proofs received',
}

const ALL: Role[] = ['owner', 'manager', 'executive', 'advisor', 'admin']
const OM: Role[] = ['owner', 'manager']
const OME: Role[] = ['owner', 'manager', 'executive']
const OMEA: Role[] = ['owner', 'manager', 'executive', 'advisor']
const OMEX: Role[] = ['owner', 'manager', 'executive', 'admin']

// First path segment → roles allowed to open it.
const PAGE_ACCESS: Record<string, Role[]> = {
  '/': ALL,
  '/cash-in': [...OMEX, 'advisor'], // Advisors: their own financed cars (steps, proofs; no money totals)
  '/cash-out': OME,
  '/sales': ALL,          // Advisors: own sales only
  '/orders': OMEA,        // Advisors: own orders only
  '/stock': OMEA,
  '/leads': OMEA,
  '/customers': OMEA,     // Advisors: own customers only
  '/tss': OMEA,
  '/ssi-nps': OMEA,
  '/insurance-renewal': OMEA,
  '/activities': OMEA,
  '/commission': OMEA,     // Advisors: own estimate only
  '/used-car': OMEA,       // future project — placeholder page for now
  '/content': OME,
  '/tasks': OMEA,
  '/vault': OME,
  '/approvals': OME,
  '/employees': OME,
  '/admin': OM,
  '/targets': OM,
  '/advisor-kpis': ['owner', 'manager', 'admin'],
}

export function canOpen(role: Role, pathname: string): boolean {
  const seg = '/' + (pathname.split('/')[1] ?? '')
  const allowed = PAGE_ACCESS[seg]
  if (!allowed) return true // unknown page → Next shows its own 404
  return allowed.includes(role)
}

// Actions (checked again on the server inside every action).
export const can = {
  approve: (r: Role) => OME.includes(r),        // Executives: money actions only up to EXEC_APPROVAL_LIMIT
  approveAnyAmount: (r: Role) => OM.includes(r),
  seeMoney: (r: Role) => r !== 'advisor',       // money totals on the Dashboard
  edit: (r: Role) => ALL.includes(r),           // add & edit items in tabs they can open
  delete: (r: Role) => OM.includes(r),          // delete items
  admin: (r: Role) => OM.includes(r),           // Team & Access
  verifyPayment: (r: Role) => OMEX.includes(r), // mark payment proofs received (no RM limit)
  uploadProof: (r: Role) => OMEA.includes(r),   // Advisors: only for their own cars
  seeAllDealerData: (r: Role) => r !== 'advisor', // Advisors see only their own sales/orders/customers
  syncDrive: (r: Role) => OM.includes(r),       // 'Sync from Drive' button
}

// Team & Access rules: a Manager can't create, change, disable, remove or reset an
// Owner, and can't make anyone an Owner. Owners can manage everyone (except themselves).
export const canManageUser = (me: Role, target: Role) => me === 'owner' || target !== 'owner'
export const assignableRoles = (me: Role): Role[] => (me === 'owner' ? [...ROLES] : ROLES.filter(r => r !== 'owner'))

export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v)
