// 👉 Insurance Renewal tab (Cars) — lists records where category='insurance_renewal'. Layout lives in
// app/_components/SimpleListTab.tsx; put extra fields in meta.
import SimpleListTab from '@/app/_components/SimpleListTab'

export const dynamic = 'force-dynamic'

export default function Page() {
  return <SimpleListTab category="insurance_renewal" title="Insurance Renewal 🛡️" caption="Customer insurance policies coming up for renewal." emptyLabel="insurance renewals" />
}
