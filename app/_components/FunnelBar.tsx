import { Fragment } from 'react'

// The pipeline river on the Dashboard. Pure presentation — pass any list of
// stages (label + value + colour class). Styles: .funnel / .fseg / .fconv in globals.css.
// `pct` (optional) shows a conversion % between stages; omit it when the stages
// aren't the same group of people moving along (e.g. "this month" counts).
export type BarStage = { label: string; value: number; cls: string; hint?: string }

export default function FunnelBar({ title, stages, pct }: { title: string; stages: BarStage[]; pct?: number[] }) {
  return (
    <div className="funnel">
      <h2>{title}</h2>
      <div className="funnel-bar">
        {stages.map((s, i) => (
          <Fragment key={s.label}>
            <div className={`fseg ${s.cls}`}>
              <div className="fbar" />
              <div className="fnum">{s.value}</div>
              <div className="flabel">{s.label}</div>
              {s.hint ? <div className="flabel" style={{ opacity: 0.7, fontSize: 11 }}>{s.hint}</div> : null}
            </div>
            {i < stages.length - 1 && (
              <div className="fconv" aria-hidden={pct ? undefined : true}>
                {pct ? <span className="p">{pct[i]}%</span> : null}
                <span className="arw" aria-hidden="true">▶</span>
              </div>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
