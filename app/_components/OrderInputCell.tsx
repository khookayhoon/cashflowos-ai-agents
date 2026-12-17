'use client'

// Orders tab inputs: Status (Owner/Manager), Order Type + Tgt Reg (SA). Saves on change.
// Read-only roles just see the saved value.
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setOrderInput, type InputResult, type OrderField } from '@/app/orders/actions'

const OPTIONS: Record<Exclude<OrderField, 'tgt_reg_date'>, Array<[string, string]>> = {
  payment_type: [['cash', 'Cash'], ['loan', 'Loan'], ['po', 'PO']],
  order_status: [['awaiting', 'Awaiting'], ['parked', 'Parked'], ['parking', 'Parking'], ['pending', 'Pending'], ['registered', 'Registered'], ['tagged', 'Tagged']], // A–Z
}
const LABEL: Record<OrderField, string> = { payment_type: 'Order Type', order_status: 'Status', tgt_reg_date: 'Target registration date (dd/mm/yy)' }

/** 'YYYY-MM-DD' → 'dd/mm/yy'. */
const dmy = (iso: string | null) => {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : ''
}

export default function OrderInputCell({ rcoNo, field, value, editable }: {
  rcoNo: string
  field: OrderField
  value: string | null
  editable: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const shown = field === 'tgt_reg_date' ? dmy(value) : value ?? ''
  const [val, setVal] = useState(shown)
  const [msg, setMsg] = useState<InputResult | null>(null)

  if (!editable) {
    if (!value) return <span className="muted">—</span>
    if (field === 'tgt_reg_date') return <span>{dmy(value)}</span>
    const label = OPTIONS[field].find(([k]) => k === value)?.[1] ?? value
    return field === 'order_status' ? <span className={`pill ost-${value}`}>{label}</span> : <span>{label}</span>
  }

  const save = (next: string) => {
    const prev = shown
    setVal(next)
    start(async () => {
      try {
        const r = await setOrderInput({ rcoNo, field, value: next })
        setMsg(r.ok ? null : r)
        if (r.ok) router.refresh()
        else setVal(prev)
      } catch (e: any) {
        setVal(prev)
        setMsg({ ok: false, message: e?.message || 'Could not save — refresh and try again.' })
      }
    })
  }

  return (
    <span className="oin">
      {field === 'tgt_reg_date' ? (
        <input
          type="text"
          inputMode="numeric"
          placeholder="dd/mm/yy"
          aria-label={LABEL[field]}
          maxLength={10}
          value={val}
          disabled={pending}
          onChange={e => setVal(e.target.value)}
          onBlur={e => { if (e.target.value.trim() !== shown) save(e.target.value.trim()) }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        />
      ) : (
        <select aria-label={LABEL[field]} value={val} disabled={pending} onChange={e => save(e.target.value)}>
          <option value="">Choose…</option>
          {OPTIONS[field].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      )}
      {msg && !msg.ok ? <span className="err">{msg.message}</span> : null}
    </span>
  )
}
