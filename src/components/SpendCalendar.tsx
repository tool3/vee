import { useState } from 'react'
import type { Day } from '../analytics/summary'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import s from './calendar.module.scss'

/**
 * The shape of the month.
 *
 * A total tells you how much; this tells you when, which is usually the more
 * useful half. Rent on the 1st, a quiet fortnight, then a weekend that cost as
 * much as the fortnight - that pattern is invisible in a category chart and
 * obvious here.
 *
 * Shading is by rank rather than by amount, because one enormous day would
 * otherwise flatten every other day to the same pale square.
 */

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

export function SpendCalendar({ days, onPick }: { days: Day[]; onPick?: (date: string) => void }) {
  const [hover, setHover] = useState<Day | null>(null)

  const spending = days.filter((d) => !d.outside && d.amount > 0)
  if (spending.length === 0) {
    return <p className={s.empty}>No spending landed in this month.</p>
  }

  const ranked = [...spending].sort((a, b) => a.amount - b.amount)
  const rankOf = new Map(ranked.map((d, i) => [d.date, i / Math.max(1, ranked.length - 1)]))

  // Five steps. Each carries its own foreground, because which end of the ramp
  // is the dark end flips between light and dark themes.
  const step = (r: number): number => (r >= 0.86 ? 5 : r >= 0.64 ? 4 : r >= 0.42 ? 3 : r >= 0.2 ? 2 : 1)

  const readout = hover ?? ranked[ranked.length - 1]!

  return (
    <div className={s.wrap}>
      <div className={s.grid} role="grid" aria-label="Spending by day">
        {WEEKDAYS.map((w, i) => (
          <span key={`${w}-${i}`} className={s.weekday} aria-hidden="true">{w}</span>
        ))}
        {days.map((d) => {
          const live = !d.outside && d.amount > 0
          const tone = live ? step(rankOf.get(d.date) ?? 0) : null
          return (
            <button
              key={d.date}
              type="button"
              className={[s.day, d.outside ? s.outside : '', live ? s.live : '']
                .filter(Boolean).join(' ')}
              style={tone
                ? { background: `var(--cal-${tone}-bg)`, color: `var(--cal-${tone}-fg)` }
                : undefined}
              onMouseEnter={() => setHover(d)}
              onFocus={() => setHover(d)}
              onMouseLeave={() => setHover(null)}
              onBlur={() => setHover(null)}
              onClick={live && onPick ? () => onPick(d.date) : undefined}
              disabled={!live}
              aria-label={`${d.date}: ${d.amount > 0 ? fmtUSD(d.amount) : 'nothing spent'}`}
            >
              <span className={s.dayNum}>{+d.date.slice(8)}</span>
            </button>
          )
        })}
      </div>

      <div className={s.readout} role="status">
        <span className={s.readoutDate}>
          {hover ? niceDate(readout.date) : `Biggest day · ${niceDate(readout.date)}`}
        </span>
        <span className={s.readoutValue}>
          {readout.amount > 0 ? fmtUSD0(readout.amount) : 'Nothing spent'}
        </span>
        {readout.count > 0 && (
          <span className={s.readoutCount}>
            {readout.count} transaction{readout.count === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  )
}

const niceDate = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC',
  })
