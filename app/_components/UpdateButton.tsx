'use client'

// Dashboard › Update (owner, 20 Dec 2026): reads the latest Toyota exports from the Google Drive folder,
// updates KKH OS, then moves the files it no longer needs to the Drive trash (via the owner's Apps
// Script — app/api/update/route.ts). Owner / Manager only.
import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Result = {
  ok: boolean
  message?: string
  summary?: { sales?: number; orders?: { active: number; closed: number; cancelled: number }; stock?: { active: number; gone: number }; warnings?: string[]; files?: { name: string; used: boolean }[] }
  obsolete?: { id: string; name: string }[]
  cleanup?: { configured: boolean; trashed: { id: string; name: string }[]; skipped: { id: string; reason: string }[]; error?: string }
}

export default function UpdateButton({ last }: { last: string | null }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Result | null>(null)
  const run = async () => {
    setBusy(true); setRes(null)
    try {
      const r = await fetch('/api/update', { method: 'POST' })
      const j: Result = await r.json().catch(() => ({ ok: false, message: `Update failed (${r.status}).` }))
      setRes(j)
      if (j.ok) router.refresh()
    } catch (e: any) {
      setRes({ ok: false, message: e?.message ?? 'Update failed — check the connection and try again.' })
    } finally { setBusy(false) }
  }
  const s = res?.summary, c = res?.cleanup
  return (
    <div className="update-box">
      <button type="button" className="btn" disabled={busy} onClick={run}>{busy ? 'Updating… (about 30 s)' : '⟳ Update from Drive'}</button>
      <span className="cap">{busy ? 'Reading the reports in Google Drive…' : last ? `Last update ${last}` : 'Reads the latest reports in Google Drive and tidies the folder'}</span>
      {res && !res.ok ? <p className="err">{res.message}</p> : null}
      {res?.ok ? (
        <div className="update-result">
          <p><b>Updated.</b> {s?.sales ?? 0} sales · {s?.orders?.active ?? 0} open orders ({s?.orders?.closed ?? 0} closed, {s?.orders?.cancelled ?? 0} cancelled) · {s?.stock?.active ?? 0} cars in TOTAL_STOCK ({s?.stock?.gone ?? 0} gone)</p>
          {s?.warnings?.length ? <p className="warn-txt">⚠️ {s.warnings.join(' · ')}</p> : null}
          {c?.trashed.length ? <p>🗑️ Moved {c.trashed.length} old file{c.trashed.length === 1 ? '' : 's'} to the Drive trash: {c.trashed.map(f => f.name).join(', ')}</p>
            : res.obsolete?.length ? <p className="warn-txt">{res.obsolete.length} old file{res.obsolete.length === 1 ? '' : 's'} not deleted{!c?.configured ? ' — Drive cleanup isn’t set up yet' : c?.error ? ' — see the error below' : ''}: {res.obsolete.map(f => f.name).join(', ')}</p>
            : <p>Drive folder already tidy — nothing to delete.</p>}
          {c?.error ? <p className="err">{c.error}</p> : null}
          {c?.skipped.length ? <p className="warn-txt">Not deleted: {c.skipped.map(f => `${f.id} (${f.reason})`).join(', ')}</p> : null}
        </div>
      ) : null}
    </div>
  )
}
