'use client'

// Commission tab › per car: discount given, rough insurance commission, accessories sold.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveCommInput } from '@/app/commission/actions'

export default function CommInputCell({ carKey, discount, insComm, accessories, editable }: {
  carKey: string; discount: number | null; insComm: number | null; accessories: boolean; editable: boolean
}) {
  const [d, setD] = useState(discount == null ? '' : String(discount))
  const [i, setI] = useState(insComm == null ? '' : String(insComm))
  const [a, setA] = useState(accessories)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const dirty = d !== (discount == null ? '' : String(discount)) || i !== (insComm == null ? '' : String(insComm)) || a !== accessories

  if (!editable) {
    return (
      <span className="comm-in-ro">
        Discount {discount == null ? '—' : `RM ${discount.toLocaleString('en-MY')}`} · Insurance {insComm == null ? '—' : `RM ${insComm.toLocaleString('en-MY')}`}{accessories ? ' · accessories' : ''}
      </span>
    )
  }
  return (
    <span className="comm-in">
      <label>Discount RM<input value={d} onChange={e => setD(e.target.value)} inputMode="decimal" maxLength={10} placeholder="0" /></label>
      <label>Insurance comm. RM<input value={i} onChange={e => setI(e.target.value)} inputMode="decimal" maxLength={10} placeholder="0 = not with us" /></label>
      <label className="chk"><input type="checkbox" checked={a} onChange={e => setA(e.target.checked)} /> Accessories</label>
      <button type="button" className="btn ghost sm" disabled={!dirty || pending} onClick={() => start(async () => {
        const r = await saveCommInput({ key: carKey, discount: d, ins_comm: i, accessories: a })
        setMsg(r.ok ? 'Saved' : r.message)
        if (r.ok) router.refresh()
      })}>{pending ? 'Saving…' : 'Save'}</button>
      {msg ? <span className={msg === 'Saved' ? 'pct-ok' : 'pct-behind'}>{msg}</span> : null}
    </span>
  )
}
