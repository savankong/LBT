'use client'
import { useState } from 'react'
import type { Point } from '@/lib/analytics/report'
import s from './analytics.module.css'

const day = (d: string, o: Intl.DateTimeFormatOptions = {}) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...o })
const when = (p: Point) => p.from === p.to ? day(p.from, { weekday: 'short' }) : `${day(p.from)} – ${day(p.to)}`

function niceMax(n: number) {
  if (n <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(n))
  return [1, 2, 4, 6, 8, 10].map(m => m * p).find(m => m >= n)!
}

export default function Chart({ points, label, unit }: { points: Point[]; label: string; unit: [string, string] }) {
  const [at, setAt] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const max = niceMax(Math.max(...points.map(p => p.n)))
  const show = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? unit[0] : unit[1]}`
  const labelled = points.length <= 7 ? points.map((_, i) => i) : [0, Math.round((points.length - 1) / 3), Math.round((points.length - 1) * 2 / 3), points.length - 1]
  const over = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect()
    setAt(Math.min(points.length - 1, Math.max(0, Math.floor((e.clientX - b.left) / b.width * points.length))))
  }
  const key = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: Math.min(points.length - 1, (at ?? -1) + 1), ArrowLeft: Math.max(0, (at ?? points.length) - 1), Home: 0, End: points.length - 1 }[e.key]
    if (to !== undefined) { e.preventDefault(); setAt(to) }
    if (e.key === 'Escape') setAt(null)
  }

  return (
    <div>
      <div className={s.chartHead}>
        <span>{label}</span>
        <button type="button" className={s.quiet} aria-pressed={table} onClick={() => setTable(t => !t)}>{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <div className={s.chartTable} tabIndex={0} role="region" aria-label={`${label}, as a table`}>
          <table className={s.table}>
            <thead><tr><th scope="col">{points[0]?.from === points[0]?.to ? 'Day' : 'Week'}</th><th scope="col" className={s.num}>{label.split(' per ')[0]}</th></tr></thead>
            <tbody>{[...points].reverse().map(p => <tr key={p.from}><td>{when(p)}</td><td className={s.num}>{p.n.toLocaleString('en-US')}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className={s.chart}>
          <div className={s.yAxis} aria-hidden="true">{[max, max / 2, 0].map(v => <span key={v}>{v.toLocaleString('en-US')}</span>)}</div>
          <div className={s.plot} tabIndex={0} role="group" aria-label={`${label}. Use the arrow keys to read each bar.`}
            onPointerMove={over} onPointerDown={over} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
            {points.map((p, i) => (
              <div key={p.from} className={s.slot}>
                <div className={`${s.bar} ${at !== null && at !== i ? s.dim : ''}`} style={{ height: `${p.n / max * 100}%`, minHeight: p.n ? 2 : 0 }} />
              </div>
            ))}
            {at !== null && points[at] && (
              <div className={s.tip} style={{ left: `${(at + .5) / points.length * 100}%`, transform: `translateX(${-(at + .5) / points.length * 100}%)` }}>
                <strong>{show(points[at].n)}</strong><span>{when(points[at])}</span>
              </div>
            )}
            <span className={s.unseen} role="status">{at !== null && points[at] ? `${when(points[at])}: ${show(points[at].n)}` : ''}</span>
          </div>
          <div className={s.xAxis} aria-hidden="true">
            {labelled.map((i, k) => {
              const pos = (i + .5) / points.length * 100
              const edge = points.length > 7 && (k === 0 ? 0 : k === labelled.length - 1 ? -100 : -50)
              return <span key={i} style={{ left: edge === 0 ? 0 : edge === -100 ? '100%' : `${pos}%`, transform: `translateX(${edge === false ? -50 : edge}%)` }}>{day(points[i].from)}</span>
            })}
          </div>
        </div>
      )}
    </div>
  )
}
