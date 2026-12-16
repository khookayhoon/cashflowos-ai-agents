'use client'

// Leads tab › deal details the SA records to help close the deal (heat comes from these).
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveLeadDeal } from '@/app/leads/actions'

type Opt = { key: string; label: string }
export type DealValue = Record<string, string | null | undefined>

export default function LeadDeal({ id, deal, loanChecks, timelines, objections }: {
  id: number; deal: DealValue; loanChecks: Opt[]; timelines: Opt[]; objections: readonly string[]
}) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(deal).map(([k, x]) => [k, x ?? ''])))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const set = (k: string) => (e: { target: { value: string } }) => setV(p => ({ ...p, [k]: e.target.value }))
  const filled = Object.values(deal).filter(Boolean).length

  if (!open) return <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>Deal details{filled ? ` (${filled})` : ''}</button>

  return (
    <div className="lead-upd lead-deal">
      <label>Variant<input value={v.variant ?? ''} onChange={set('variant')} maxLength={60} placeholder="e.g. Yaris Cross HEV" /></label>
      <label>Colour<input value={v.colour ?? ''} onChange={set('colour')} maxLength={30} placeholder="e.g. Grey 1G3" /></label>
      <label>Payment
        <select value={v.payment ?? ''} onChange={set('payment')}><option value="">—</option><option value="loan">Loan</option><option value="cash">Cash</option></select>
      </label>
      {v.payment !== 'cash' ? (
        <>
          <label>Loan pre-check
            <select value={v.loan_check ?? ''} onChange={set('loan_check')}><option value="">—</option>{loanChecks.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
          </label>
          <label>Bank<input value={v.bank ?? ''} onChange={set('bank')} maxLength={30} placeholder="e.g. PBB" /></label>
        </>
      ) : null}
      <label>Budget / instalment<input value={v.budget ?? ''} onChange={set('budget')} maxLength={40} placeholder="e.g. RM 900 / month" /></label>
      <label>Trade-in car<input value={v.trade_in ?? ''} onChange={set('trade_in')} maxLength={80} placeholder="e.g. Myvi 2015" /></label>
      <label>Buying when
        <select value={v.timeline ?? ''} onChange={set('timeline')}><option value="">—</option>{timelines.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
      </label>
      <label>Test drive date<input type="date" value={v.td_date ?? ''} onChange={set('td_date')} /></label>
      <label>Quotation sent<input type="date" value={v.quote_date ?? ''} onChange={set('quote_date')} /></label>
      <label>TSS offered
        <select value={v.tss_offered ?? ''} onChange={set('tss_offered')}><option value="">—</option><option value="yes">Yes — offered</option><option value="taken">Yes — customer takes it</option><option value="no">Not yet</option></select>
      </label>
      <label>Main objection
        <select value={v.objection ?? ''} onChange={set('objection')}><option value="">—</option>{objections.map(o => <option key={o} value={o}>{o}</option>)}</select>
      </label>
      <label className="wide">Note<input value={v.objection_note ?? ''} onChange={set('objection_note')} maxLength={120} placeholder="e.g. Waiting for bonus in January" /></label>
      <div className="lead-upd-btns">
        <button type="button" className="btn sm" disabled={pending} onClick={() => start(async () => {
          const r = await saveLeadDeal({ id, deal: v })
          setMsg(r.ok ? null : r.message)
          if (r.ok) { setOpen(false); router.refresh() }
        })}>{pending ? 'Saving…' : 'Save details'}</button>
        <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
        {msg ? <span className="pct-behind">{msg}</span> : null}
      </div>
    </div>
  )
}
