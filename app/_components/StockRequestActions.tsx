'use client'

// Stock › Stock requests: tag a matching free car, or copy the WhatsApp text, download the renamed
// LoU and mark "requested from Hiewa".
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { markHiewaRequested, tagCar } from '@/app/stock/actions'

// The owner's usual message to the Hiewa WhatsApp group; the greeting follows the time it's copied
// (Malaysia time): before 12:00 morning, before 19:00 afternoon, else evening.
function whatsappText(carText: string) {
  const h = new Date(Date.now() + 8 * 3600_000).getUTCHours()
  const greet = h < 12 ? 'Good morning' : h < 19 ? 'Good afternoon' : 'Good evening'
  return `${greet}, M1 requests ${carText}, which is good for this month’s registration. Thank you for your assistance!`
}

export default function StockRequestActions({ rcoNo, candidates, carText, fileHref, fileName, hiewa }: {
  rcoNo: string
  candidates: { carKey: string; label: string }[]
  carText: string // e.g. "CrossV 089"
  fileHref: string | null
  fileName: string | null
  hiewa: boolean
}) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()
  const router = useRouter()
  const run = (f: () => Promise<{ ok: boolean; message: string }>) => start(async () => {
    const r = await f()
    setMsg({ ok: r.ok, text: r.message })
    if (r.ok) router.refresh()
  })
  return (
    <div className="req-act">
      {candidates.length ? (
        <div className="req-cands">
          <span className="dt-sub pct-ok">Matching free car{candidates.length === 1 ? '' : 's'} in our stock:</span>
          {candidates.map(c => (
            <button key={c.carKey} type="button" className="btn sm" disabled={pending} onClick={() => run(() => tagCar({ carKey: c.carKey, kind: 'order', rcoNo }))}>Tag {c.label}</button>
          ))}
        </div>
      ) : (
        <div className="req-cands">
          <span className="dt-sub neg">No matching free car — request from Hiewa:</span>
          {fileHref ? <a className="btn ghost sm" href={fileHref}>⬇ {fileName ?? 'Download file'}</a> : null}
          <button type="button" className="btn ghost sm" title={whatsappText(carText)} onClick={async () => { try { await navigator.clipboard.writeText(whatsappText(carText)); setCopied(true) } catch { setCopied(false) } }}>{copied ? 'Copied ✓' : 'Copy WhatsApp text'}</button>
          {hiewa ? <span className="pill pending">Requested from Hiewa</span> : (
            <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => markHiewaRequested(rcoNo))}>Mark requested from Hiewa</button>
          )}
        </div>
      )}
      {msg ? <span className={`dt-sub ${msg.ok ? 'pct-ok' : 'pct-behind'}`}>{msg.text}</span> : null}
    </div>
  )
}
