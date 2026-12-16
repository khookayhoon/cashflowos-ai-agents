// 🚙 Used car — future project (owner, 16 Dec 2026). Placeholder so it already has its place in the
// menu under Customers; build it out when the project starts.
import { requireUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function UsedCar() {
  await requireUser(['owner', 'manager', 'executive', 'advisor'])
  return (
    <>
      <h1 className="ph">Used car 🚙</h1>
      <p className="cap">Trade-ins and used-car sales for our customers.</p>
      <div className="empty">Coming soon — this is a future project. When we start it, this tab will hold used-car stock, trade-in valuations and enquiries.</div>
    </>
  )
}
