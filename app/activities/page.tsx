// 👉 Activities tab (Cars) — lists records where category='activity'. Layout lives in
// app/_components/SimpleListTab.tsx; put extra fields in meta.
import SimpleListTab from '@/app/_components/SimpleListTab'

export const dynamic = 'force-dynamic'

export default function Page() {
  return <SimpleListTab category="activity" title="Activities 📅" caption="Showroom and sales activities — events, test drives, roadshows." emptyLabel="activities" />
}
