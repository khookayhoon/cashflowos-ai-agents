// 👉 TSS tab (Cars) — lists records where category='tss'. Layout lives in
// app/_components/SimpleListTab.tsx; put extra fields in meta.
import SimpleListTab from '@/app/_components/SimpleListTab'

export const dynamic = 'force-dynamic'

export default function Page() {
  return <SimpleListTab category="tss" title="TSS 🔧" caption="TSS items for your cars and customers — open, overdue and done." emptyLabel="TSS items" />
}
