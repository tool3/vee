import { useState } from 'react'
import type { Slice } from '../analytics/summary'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import { categoryColor } from './palette'
import s from './incomebar.module.scss'

/**
 * Every dollar that came in, as one bar.
 *
 * The bar is the month. Its full width is what arrived; the segments are where
 * it went, largest first; whatever is left over at the right is what you kept.
 * One object answers both questions a person actually has - how did I do, and
 * where did it go - without asking them to hold a percentage in their head
 * while they read a second chart.
 *
 * When spending ran past income the bar keeps going, and a marked line shows
 * where the money ran out. Overspending should look like overflowing, not like
 * a bar that quietly reached the end of its track.
 */

const MIN_VISIBLE = 0.9

export function IncomeBar({
  slices, income, spend, onSelect,
}: {
  slices: Slice[]
  income: number
  spend: number
  kept: number
  onSelect?: (category: string) => void
}) {
  const [active, setActive] = useState<string | null>(null)

  const over = spend > income
  const scale = Math.max(income, spend, 0.01)
  const pct = (v: number): number => (v / scale) * 100

  const shown = slices.slice(0, 8)
  const rest = slices.slice(8)
  const restTotal = rest.reduce((sum, x) => sum + x.amount, 0)
  const segments = restTotal > 0
    ? [...shown, {
        label: `${rest.length} smaller categories`,
        amount: restTotal,
        share: restTotal / Math.max(spend, 0.01),
        count: rest.reduce((n, x) => n + x.count, 0),
        essential: false,
      }]
    : shown

  const keptWidth = over ? 0 : pct(income - spend)

  return (
    <div className={s.wrap}>
      <div
        className={s.track}
        role="img"
        aria-label={
          over
            ? `Spent ${fmtUSD0(spend)} against ${fmtUSD0(income)} that came in, ${fmtUSD0(spend - income)} more than arrived`
            : `Spent ${fmtUSD0(spend)} of ${fmtUSD0(income)} that came in, keeping ${fmtUSD0(income - spend)}`
        }
        onMouseLeave={() => setActive(null)}
      >
        {segments.map((seg, i) => {
          const width = Math.max(pct(seg.amount), MIN_VISIBLE)
          const dim = active !== null && active !== seg.label
          const clickable = Boolean(onSelect) && !seg.label.includes('smaller categories')
          return (
            <button
              key={seg.label}
              type="button"
              className={`${s.seg} ${dim ? s.dim : ''} ${clickable ? s.clickable : ''}`}
              style={{
                width: `${width}%`,
                background: categoryColor(seg.label),
                animationDelay: `${i * 45}ms`,
              }}
              onMouseEnter={() => setActive(seg.label)}
              onFocus={() => setActive(seg.label)}
              onBlur={() => setActive(null)}
              onClick={clickable ? () => onSelect!(seg.label) : undefined}
              aria-label={`${seg.label}, ${fmtUSD(seg.amount)}`}
              title={`${seg.label} · ${fmtUSD(seg.amount)}`}
            />
          )
        })}

        {keptWidth > 0 && (
          <span
            className={s.kept}
            style={{ width: `${keptWidth}%` }}
            title={`Kept ${fmtUSD(income - spend)}`}
          >
            <span className={s.keptLabel}>kept</span>
          </span>
        )}

        {over && (
          <span className={s.overflowMark} style={{ left: `${pct(income)}%` }} aria-hidden="true">
            {/* This bar is ordered by size, so the line marks HOW MUCH arrived,
                not when it ran out. The runway underneath answers "when". */}
            <span className={s.overflowFlag}>{fmtUSD0(income)} came in</span>
          </span>
        )}
      </div>

      <ul className={s.legend}>
        {segments.slice(0, 6).map((seg) => (
          <li
            key={seg.label}
            className={`${s.legendItem} ${active !== null && active !== seg.label ? s.legendDim : ''}`}
            onMouseEnter={() => setActive(seg.label)}
            onMouseLeave={() => setActive(null)}
          >
            <span className={s.dot} style={{ background: categoryColor(seg.label) }} aria-hidden="true" />
            <span className={s.legendName}>{seg.label}</span>
            <span className={s.legendValue}>{fmtUSD0(seg.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
