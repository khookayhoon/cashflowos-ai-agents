// 👉 SSI &amp; NPS tab (Cars) — lists records where category='ssi_nps'. Layout lives in
// app/_components/SimpleListTab.tsx; put extra fields in meta.
import SimpleListTab from '@/app/_components/SimpleListTab'

export const dynamic = 'force-dynamic'

export default function Page() {
  return <SimpleListTab category="ssi_nps" title="SSI & NPS ⭐" caption="Customer satisfaction (SSI) and Net Promoter Score (NPS) follow-ups." emptyLabel="SSI or NPS items" />
}
