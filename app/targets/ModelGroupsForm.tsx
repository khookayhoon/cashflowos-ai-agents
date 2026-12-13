'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MODEL_GROUPS, type ModelGroup } from '@/lib/model-defs'
import { setModelGroup } from './actions'

type Fam = { prefix: string; n: number; group: ModelGroup; mapped: boolean }

// Owner: which model codes belong to Vios / Yaris / Cross / Hilux / Veloz / Others.
export default function ModelGroupsForm({ families, canEdit }: { families: Fam[]; canEdit: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <section className="abox">
      <header className="abox-h"><h2>Model groups — the 5 main models</h2>{msg ? <span className="abox-count">{msg}</span> : null}</header>
      <div className="abox-b">
        <p className="cap" style={{ marginTop: 0 }}>
          Each model code from the dealer reports counts under one model. Codes not set here count as <b>Others</b>.
          {canEdit ? '' : ' Only the Owner can change these.'}
        </p>
        <table className="tbl">
          <thead><tr><th>Model code</th><th>Records</th><th>Counts as</th></tr></thead>
          <tbody>
            {families.map(f => (
              <tr key={f.prefix}>
                <td data-label="Model code"><code>{f.prefix}</code></td>
                <td data-label="Records">{f.n}</td>
                <td data-label="Counts as">
                  {canEdit ? (
                    <select
                      className="role-select"
                      defaultValue={f.group}
                      disabled={pending}
                      aria-label={`Model group for ${f.prefix}`}
                      onChange={e => {
                        const g = e.currentTarget.value
                        start(async () => {
                          const r = await setModelGroup(f.prefix, g)
                          setMsg(r.message)
                          if (r.ok) router.refresh()
                        })
                      }}
                    >
                      {MODEL_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  ) : (
                    f.group
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
