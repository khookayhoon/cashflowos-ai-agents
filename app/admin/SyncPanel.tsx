'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { dmy, dmyTime } from '@/lib/fmt-date'

type Run = null | {
  started_at: string; finished_at: string | null; trigger: string; triggered_by: string | null
  ok: boolean | null; error: string | null
  summary: { sales?: number; orders?: { active: number; closed: number }; stock?: { active: number }; allocations?: { active: number }; cashIn?: { bankWaiting: number }; customers?: number; warnings?: string[] }
}

const when = (iso: string) =>
  dmyTime(iso)

const TRIGGER: Record<string, string> = { manual: 'Sync now', daily: 'daily auto-sync', upload: 'file upload', cli: 'setup import' }

// "Dealer data sync" box on Team & Access (Owner / Manager).
export default function SyncPanel({ driveReady, robot, lastRun }: { driveReady: boolean; robot: string | null; lastRun: Run }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function send(body?: FormData) {
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/sync', body ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const j = await res.json().catch(() => ({}))
      if (res.ok && j.ok) {
        const s = j.summary || {}
        setMsg({ ok: true, text: `Done — ${s.sales ?? 0} sales, ${s.orders?.active ?? 0} open orders, ${s.stock?.active ?? 0} stock units, ${s.customers ?? 0} customers${s.ssi ? `, ${s.ssi.responses} SSI surveys (${s.ssi.exports} export${s.ssi.exports === 1 ? '' : 's'})` : ''}${s.tss ? `, ${s.tss.packages} TSS packages (${s.tss.salesTeam} sales · ${s.tss.serviceTeam} service · ${s.tss.notCounted} not counted)` : ''}.${s.warnings?.length ? ' Note: ' + s.warnings.join(' ') : ''}` })
        router.refresh()
      } else setMsg({ ok: false, text: j.message || 'Sync failed.' })
    } catch {
      setMsg({ ok: false, text: 'Could not reach the server. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="abox aqua">
      <header className="abox-h"><h2>Dealer data sync</h2></header>
      <div className="abox-b">
        <p className="cap" style={{ marginTop: 0 }}>
          Drop fresh exports (Vehicle Sales, Sales Register, STM Outstanding, TOTAL_STOCK, FDPDetails) into the Google Drive folder.
          KKH OS imports them every morning before the 9am brief, or now with the button. Re-syncing updates rows — it never duplicates.
        </p>
        <p style={{ margin: '8px 0' }}>
          {lastRun ? (
            <>
              Last sync: <b>{when(lastRun.started_at)}</b> ({TRIGGER[lastRun.trigger] ?? lastRun.trigger}
              {lastRun.triggered_by ? ` by ${lastRun.triggered_by}` : ''}) —{' '}
              {lastRun.ok ? (
                <span>{lastRun.summary.sales ?? 0} sales · {lastRun.summary.orders?.active ?? 0} open orders · {lastRun.summary.stock?.active ?? 0} stock · {lastRun.summary.cashIn?.bankWaiting ?? 0} bank payments waiting</span>
              ) : lastRun.ok === false ? (
                <span className="pill st-disabled">failed: {lastRun.error}</span>
              ) : (
                <span>running…</span>
              )}
            </>
          ) : (
            'Not synced yet.'
          )}
        </p>
        {driveReady ? (
          <p className="cap">Connected to Google Drive{robot ? <> as <code>{robot}</code></> : null}.</p>
        ) : (
          <p className="cap">Google Drive isn&apos;t connected yet — use the upload below until it is.</p>
        )}
        <div className="row-actions" style={{ marginTop: 8 }}>
          <button type="button" className="btn" disabled={busy || !driveReady} onClick={() => send()}>
            {busy ? 'Syncing…' : 'Sync from Drive now'}
          </button>
          <input ref={fileRef} type="file" multiple accept=".xls,.xlsx,.csv" aria-label="Export files to upload" style={{ maxWidth: 260 }} />
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              const fs = fileRef.current?.files
              if (!fs || fs.length === 0) return setMsg({ ok: false, text: 'Choose the export files first.' })
              const fd = new FormData()
              for (const f of Array.from(fs)) fd.append('files', f)
              send(fd)
            }}
          >
            Upload &amp; import files
          </button>
        </div>
        {msg ? <div className={`abox-alert ${msg.ok ? 'ok' : 'bad'}`} style={{ marginTop: 12, marginBottom: 0 }} role="status"><p>{msg.text}</p></div> : null}
      </div>
    </section>
  )
}
