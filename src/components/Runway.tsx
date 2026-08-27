import { useMemo, useState } from 'react'
import type { RunwayPoint } from '../analytics/summary'
import { fmtUSD0 } from '../lib/money'
import s from './runway.module.scss'

/**
 * When, not how much.
 *
 * The bar above this says where the money went, ordered by size, which means
 * it cannot say when any of it happened. This runs the month forward a day at
 * a time: pay lands and the line jumps, spending pulls it back down, and if it
 * crosses zero that crossing is the day the month stopped being affordable.
 *
 * "You spent more than came in" is a verdict. "You ran out on the 23rd" is
 * something a person can act on next month.
 */

const W = 720
const H = 92
const PAD = { top: 14, bottom: 18, left: 0, right: 0 }

export function Runway({
  points, ranOutOn,
}: {
  points: RunwayPoint[]
  ranOutOn: string | null
}) {
  const [hover, setHover] = useState<number | null>(null)

  const geom = useMemo(() => {
    const values = points.map((p) => p.left)
    const high = Math.max(...values, 0)
    const low = Math.min(...values, 0)
    const span = high - low || 1
    const innerH = H - PAD.top - PAD.bottom
    const x = (i: number) =>
      points.length <= 1 ? W / 2 : (i / (points.length - 1)) * W
    const y = (v: number) => PAD.top + innerH - ((v - low) / span) * innerH
    return { x, y, zero: PAD.top + innerH - ((0 - low) / span) * innerH }
  }, [points])

  if (points.length < 2) return null

  const line = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${geom.x(i).toFixed(1)} ${geom.y(p.left).toFixed(1)}`)
    .join(' ')
  const area = `${line} L ${W} ${geom.zero.toFixed(1)} L 0 ${geom.zero.toFixed(1)} Z`

  const ranOutAt = ranOutOn ? points.findIndex((p) => p.date === ranOutOn) : -1
  const shown = hover ?? (ranOutAt !== -1 ? ranOutAt : points.length - 1)
  const point = points[shown]!

  return (
    <div className={s.wrap}>
      <div className={s.plot}>
        <svg
          className={s.svg}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={
            ranOutOn
              ? `What was left, day by day. It ran out on ${dayLabel(ranOutOn)}.`
              : 'What was left, day by day. It stayed above zero all month.'
          }
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            <clipPath id="runway-above">
              <rect x="0" y="0" width={W} height={geom.zero} />
            </clipPath>
            <clipPath id="runway-below">
              <rect x="0" y={geom.zero} width={W} height={H - geom.zero} />
            </clipPath>
          </defs>

          <path d={area} className={s.fillAbove} clipPath="url(#runway-above)" />
          <path d={area} className={s.fillBelow} clipPath="url(#runway-below)" />

          <line className={s.zero} x1={0} x2={W} y1={geom.zero} y2={geom.zero} />

          <path d={line} className={s.lineAbove} clipPath="url(#runway-above)" />
          <path d={line} className={s.lineBelow} clipPath="url(#runway-below)" />

          {ranOutAt !== -1 && (
            <line
              className={s.ranOutRule}
              x1={geom.x(ranOutAt)}
              x2={geom.x(ranOutAt)}
              y1={PAD.top - 8}
              y2={H - PAD.bottom + 4}
            />
          )}

          {points.map((p, i) => (
            <rect
              key={p.date}
              className={s.hit}
              x={geom.x(i) - W / points.length / 2}
              y={0}
              width={W / points.length}
              height={H}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={-1}
              aria-hidden="true"
            />
          ))}
        </svg>

        {/* The plot is deliberately stretched to the card width, which turns any
            circle drawn inside it into an ellipse. The marker sits outside that
            coordinate system and is positioned in per cent, so it stays round at
            every width. */}
        <span
          className={s.marker}
          style={{
            left: `${(geom.x(shown) / W) * 100}%`,
            top: `${(geom.y(point.left) / H) * 100}%`,
          }}
          aria-hidden="true"
        />
      </div>

      <div className={s.readout}>
        <span className={ranOutOn ? s.flagBad : s.flagOk}>
          {ranOutOn
            ? `Ran out on ${dayLabel(ranOutOn)}`
            : 'Stayed ahead all month'}
        </span>
        <span className={s.readoutDay}>{dayLabel(point.date)}</span>
        <span className={`${s.readoutValue} ${point.left < 0 ? s.negative : ''}`}>
          {point.left < 0
            ? `${fmtUSD0(Math.abs(point.left))} behind`
            : `${fmtUSD0(point.left)} left`}
        </span>
      </div>
    </div>
  )
}

const dayLabel = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  })
