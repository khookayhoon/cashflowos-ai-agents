'use client'

// Link this user's Telegram so the KKH bot can send SOS updates. The bot tells you your id when
// you message it ("Your Telegram id is …").
import { useState, useTransition } from 'react'
import { linkTelegram } from '@/app/sos/actions'

export default function TelegramLink({ current, botName }: { current: string | null; botName: string }) {
  const [v, setV] = useState(current ?? '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="tg-link">
      <span>📲 <b>Telegram alerts</b> (SOS replies, disbursement slips){current ? ' — linked' : ''}: message <b>@{botName}</b> once, copy the id number it replies with, paste it here.</span>
      <input value={v} onChange={e => setV(e.target.value)} inputMode="numeric" maxLength={15} placeholder="e.g. 123456789" />
      <button type="button" className="btn ghost sm" disabled={pending} onClick={() => start(async () => { const r = await linkTelegram(v); setMsg({ ok: r.ok, text: r.message }) })}>{pending ? 'Saving…' : current ? 'Update' : 'Link'}</button>
      {msg ? <span className={msg.ok ? 'pct-ok' : 'pct-behind'}>{msg.text}</span> : null}
    </div>
  )
}
