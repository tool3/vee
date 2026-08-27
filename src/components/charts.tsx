import { useMemo, useRef, useState } from 'react'
import type { AccountTotal, CategoryTotal, MonthTotal } from '../analytics/aggregate'
import { cents, fmtCompact, fmtPct, fmtUSD, fmtUSD0 } from '../lib/money'
import { monthLabel } from '../lib/dates'
import { Empty, Legend, Tooltip, seriesColor, type TooltipState } from './ui'
import c from './charts.module.scss'

/* ---------------------------------------------------------------------------
 * Category spend - horizontal bars.
 * ONE series, so ONE colour for every bar. A darker-where-bigger ramp on
 * nominal categories would double-encode length as hue and burn the only free
 * channel on information the bar already shows.
 * ------------------------------------------------------------------------- */
export interface BarRow {
  label: string
  amount: number
  share: number
  count: number
}

/**
 * Ranked horizontal bars. ONE series, so ONE colour for every bar - a
 * darker-where-bigger ramp on nominal categories would double-encode bar
 * length as hue and burn the only free channel on information already shown.
 */
export function RankedBars({
  rows: input, onSelect, max = 12, unit = 'transaction',
}: {
  rows: BarRow[]
  onSelect?: (label: string) => void
  max?: number
  unit?: string
}) {
  if (input.length === 0) return <Empty>Nothing to show in this slice.</Empty>

  const shown = input.slice(0, max)
  const tail = input.slice(max)
  const rows: (BarRow & { folded?: string[] })[] = tail.length
    ? [...shown, {
        label: `Everything else (${tail.length})`,
        amount: cents(tail.reduce((sum, x) => sum + x.amount, 0)),
        share: tail.reduce((sum, x) => sum + x.share, 0),
        count: tail.reduce((sum, x) => sum + x.count, 0),
        folded: tail.slice(0, 12).map((x) => x.label),
      }]
    : shown

  const peak = Math.max(...rows.map((r) => r.amount), 1)

  return (
    <div className={c.bars} role="table" aria-label="Spending, largest first">
      <div className={c.barHead} role="row">
        <span role="columnheader">Name</span>
        <span role="columnheader" className="visually-hidden">Relative size</span>
        <span role="columnheader" className={c.num}>Share</span>
        <span role="columnheader" className={c.num}>Amount</span>
      </div>
      {rows.map((r) => {
        const clickable = Boolean(onSelect) && !r.folded
        const Row = clickable ? 'button' : 'div'
        return (
          <Row
            key={r.label}
            role="row"
            className={`${c.barRow} ${clickable ? c.barRowClickable : ''}`}
            {...(clickable ? { type: 'button' as const, onClick: () => onSelect!(r.label) } : {})}
            title={r.folded ? r.folded.join(', ') : `${r.count} ${unit}${r.count === 1 ? '' : 's'}`}
          >
            <span className={c.barName} role="cell">{r.label}</span>
            <span className={c.barTrack} role="cell">
              <span className={c.barFill} style={{ width: `${Math.max((r.amount / peak) * 100, 0.6)}%` }} />
            </span>
            <span className={`${c.barShare} ${c.num}`} role="cell">{fmtPct(r.share)}</span>
            <span className={`${c.barValue} ${c.num}`} role="cell">{fmtUSD0(r.amount)}</span>
          </Row>
        )
      })}
    </div>
  )
}

export function CategoryBars({
  categories, onSelect, max = 12,
}: {
  categories: CategoryTotal[]
  onSelect?: (category: string) => void
  max?: number
}) {
  return (
    <RankedBars
      rows={categories.map((x) => ({ label: x.category, amount: x.amount, share: x.share, count: x.count }))}
      {...(onSelect ? { onSelect } : {})}
      max={max}
    />
  )
}

/* ---------------------------------------------------------------------------
 * Donut - part-to-whole at a glance. Capped at six slices plus a folded
 * remainder: past that, adjacent classes blur and it stops being readable.
 * Every slice is direct-labelled beside the chart, so nothing is carried by
 * colour alone.
 * ------------------------------------------------------------------------- */
export function DonutChart({
  rows: input, total, max = 6, onSelect,
}: {
  rows: BarRow[]
  total: number
  max?: number
  onSelect?: (label: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  if (input.length === 0 || total <= 0) return <Empty>Nothing to show in this slice.</Empty>

  const head = input.slice(0, max)
  const tail = input.slice(max)
  const rows: BarRow[] = tail.length
    ? [...head, {
        label: `Everything else (${tail.length})`,
        amount: cents(tail.reduce((s2, x) => s2 + x.amount, 0)),
        share: tail.reduce((s2, x) => s2 + x.share, 0),
        count: tail.reduce((s2, x) => s2 + x.count, 0),
      }]
    : head

  const sum = rows.reduce((s2, r) => s2 + r.amount, 0) || 1
  const R = 100
  const ring = 26
  // The 2px surface gap, expressed as an angle at this radius.
  const gapDeg = (2 / (2 * Math.PI * (R - ring / 2))) * 360

  let angle = -90
  const arcs = rows.map((r, i) => {
    const sweep = (r.amount / sum) * 360
    const a0 = angle + gapDeg / 2
    const a1 = angle + sweep - gapDeg / 2
    angle += sweep
    return { row: r, a0, a1: Math.max(a1, a0 + 0.4), color: sliceColor(i, rows.length) }
  })

  return (
    <div className={c.donutWrap}>
      <div className={c.donutFig}>
        <svg viewBox="-110 -110 220 220" className={c.donutSvg} role="img" aria-label="Share of spending">
          {arcs.map((a, i) => (
            <path
              key={a.row.label}
              d={donutArc(a.a0, a.a1, R, R - ring)}
              fill={a.color}
              opacity={hover === null || hover === i ? 1 : 0.35}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={onSelect && !a.row.label.startsWith('Everything else') ? () => onSelect(a.row.label) : undefined}
              style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'opacity 120ms ease' }}
            />
          ))}
          <text className={c.donutTotal} x={0} y={-4} textAnchor="middle">
            {fmtCompact(hover === null ? total : arcs[hover]!.row.amount)}
          </text>
          <text className={c.donutCaption} x={0} y={16} textAnchor="middle">
            {hover === null ? 'total spent' : truncate(arcs[hover]!.row.label, 18)}
          </text>
        </svg>
      </div>

      <ul className={c.donutLegend}>
        {arcs.map((a, i) => (
          <li
            key={a.row.label}
            className={c.donutLegendItem}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className={c.donutSwatch} style={{ background: a.color }} aria-hidden="true" />
            <span className={c.donutLegendName}>{a.row.label}</span>
            <span className={c.donutLegendPct}>{fmtPct(a.row.amount / sum)}</span>
            <span className={c.donutLegendValue}>{fmtUSD0(a.row.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const truncate = (s2: string, n: number): string => (s2.length > n ? `${s2.slice(0, n - 1)}…` : s2)

/** Fixed slot order; the folded remainder always takes the de-emphasis grey. */
function sliceColor(i: number, count: number): string {
  const isTail = i === count - 1 && count > 6
  if (isTail) return 'var(--de-emphasis)'
  return [
    'var(--series-1)', 'var(--series-2)', 'var(--series-3)',
    'var(--series-4)', 'var(--series-5)', 'var(--series-6)',
  ][i] ?? 'var(--de-emphasis)'
}

function donutArc(a0: number, a1: number, rOuter: number, rInner: number): string {
  const p = (deg: number, r: number): [number, number] => {
    const rad = (deg * Math.PI) / 180
    return [Math.cos(rad) * r, Math.sin(rad) * r]
  }
  const large = a1 - a0 > 180 ? 1 : 0
  const [x0, y0] = p(a0, rOuter)
  const [x1, y1] = p(a1, rOuter)
  const [x2, y2] = p(a1, rInner)
  const [x3, y3] = p(a0, rInner)
  return [
    `M ${x0} ${y0}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${x1} ${y1}`,
    `L ${x2} ${y2}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${x3} ${y3}`,
    'Z',
  ].join(' ')
}

/* ---------------------------------------------------------------------------
 * Compare two months - a diverging bar per category, centred on "no change".
 * Warm/cool poles so the two directions read as opposite; grey at the middle.
 * ------------------------------------------------------------------------- */
export interface CompareRow { label: string; now: number; prev: number }

export function CompareChart({
  rows, nowLabel, prevLabel, max = 12,
}: {
  rows: CompareRow[]
  nowLabel: string
  prevLabel: string
  max?: number
}) {
  if (rows.length === 0) {
    return <Empty>Two months of statements are needed to compare.</Empty>
  }

  const withDelta = rows
    .map((r) => ({ ...r, delta: cents(r.now - r.prev) }))
    .filter((r) => Math.abs(r.delta) >= 1)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, max)

  if (withDelta.length === 0) {
    return <Empty>Spending was essentially unchanged between these two months.</Empty>
  }

  const peak = Math.max(...withDelta.map((r) => Math.abs(r.delta)), 1)
  const up = withDelta.filter((r) => r.delta > 0).reduce((s2, r) => s2 + r.delta, 0)
  const down = withDelta.filter((r) => r.delta < 0).reduce((s2, r) => s2 + r.delta, 0)

  return (
    <div>
      <div className={c.compareHead}>
        <Legend
          items={[
            { label: `More than ${prevLabel}`, color: 'var(--series-2)' },
            { label: `Less than ${prevLabel}`, color: 'var(--series-1)' },
          ]}
        />
        <span className={c.compareSummary}>
          {fmtUSD0(up)} more · {fmtUSD0(Math.abs(down))} less
        </span>
      </div>

      <div className={c.compareRows} role="table" aria-label={`${nowLabel} compared with ${prevLabel}`}>
        {withDelta.map((r) => {
          const pct = (Math.abs(r.delta) / peak) * 50
          const more = r.delta > 0
          return (
            <div key={r.label} className={c.compareRow} role="row">
              <span className={c.compareName} role="cell">{r.label}</span>
              <span className={c.compareTrack} role="cell">
                <span className={c.compareAxis} aria-hidden="true" />
                <span
                  className={more ? c.compareFillUp : c.compareFillDown}
                  style={more
                    ? { left: '50%', width: `${pct}%` }
                    : { right: '50%', width: `${pct}%` }}
                />
              </span>
              <span className={`${c.compareDelta} ${more ? c.deltaUp : c.deltaDown}`} role="cell">
                {more ? '+' : '−'}{fmtUSD0(Math.abs(r.delta))}
              </span>
              <span className={c.compareThen} role="cell">
                {fmtUSD0(r.prev)} → {fmtUSD0(r.now)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------------------
 * Funding source - part-to-whole. Categorical colour per account, assigned by
 * the account's stable index so a filter never repaints it.
 * ------------------------------------------------------------------------- */
export function FundingSplit({
  accounts, colorFor, total,
}: {
  accounts: AccountTotal[]
  colorFor: (accountId: string) => string
  total: number
}) {
  if (accounts.length === 0) return <Empty>No spending to attribute yet.</Empty>

  return (
    <div>
      <div className={c.stack} role="img" aria-label="Share of spending by funding source">
        {accounts.map((a) => (
          <div
            key={a.accountId}
            className={c.stackSeg}
            style={{ width: `${Math.max(a.share * 100, 1.5)}%`, background: colorFor(a.accountId) }}
            title={`${a.label}: ${fmtUSD(a.amount)}`}
          />
        ))}
      </div>

      <div className={c.tableScroll}>
      <table className={c.stackTable}>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Type</th>
            <th scope="col" className={c.num}>Charges</th>
            <th scope="col" className={c.num}>Spend</th>
            <th scope="col" className={c.num}>Share</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.accountId}>
              <td>
                <span className={c.nameCell}>
                  <span
                    style={{
                      width: 10, height: 10, borderRadius: 3,
                      background: colorFor(a.accountId), flex: 'none',
                    }}
                    aria-hidden="true"
                  />
                  {a.label}
                </span>
              </td>
              <td style={{ fontVariantNumeric: 'normal', color: 'var(--text-secondary)' }}>
                {a.kind === 'credit' ? 'Credit' : a.kind === 'savings' ? 'Savings' : 'Checking'}
              </td>
              <td className={c.num}>{a.count}</td>
              <td className={c.num}>{fmtUSD(a.amount)}</td>
              <td className={c.num}>{fmtPct(a.share, 1)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td style={{ fontWeight: 650, fontVariantNumeric: 'normal' }}>Total</td>
            <td />
            <td className={c.num}>{accounts.reduce((s, a) => s + a.count, 0)}</td>
            <td className={c.num} style={{ fontWeight: 650 }}>{fmtUSD(total)}</td>
            <td className={c.num}>100%</td>
          </tr>
        </tfoot>
      </table>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------------------
 * Monthly trend - two series on ONE axis (both are dollars). Legend always
 * present; end-labels only, never a number on every point.
 * ------------------------------------------------------------------------- */
/**
 * The trend always spans the WHOLE import, never the current filter: drilling
 * into one month should not make the chart that gives that month context
 * disappear. The selected month is emphasised instead.
 */
export function TrendChart({
  months, activeMonth,
}: {
  months: MonthTotal[]
  activeMonth?: string | null
}) {
  const [hover, setHover] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  const W = 680
  const H = 240
  const pad = { top: 16, right: 56, bottom: 30, left: 52 }

  const geom = useMemo(() => {
    const peak = Math.max(1, ...months.map((m) => Math.max(m.spend, m.income)))
    const ticks = niceTicks(peak, 4)
    const yMax = ticks[ticks.length - 1] ?? peak
    const innerW = W - pad.left - pad.right
    const innerH = H - pad.top - pad.bottom
    const x = (i: number) =>
      pad.left + (months.length <= 1 ? innerW / 2 : (i / (months.length - 1)) * innerW)
    const y = (v: number) => pad.top + innerH - (v / yMax) * innerH
    return { ticks, yMax, x, y, innerW, innerH }
  }, [months])

  if (months.length < 2) {
    return (
      <Empty>
        One month imported so far. Add a second statement period and the trend appears
        here.
      </Empty>
    )
  }

  const path = (key: 'spend' | 'income'): string =>
    months.map((m, i) => `${i === 0 ? 'M' : 'L'} ${geom.x(i).toFixed(1)} ${geom.y(m[key]).toFixed(1)}`).join(' ')

  const last = months.length - 1
  const lastMonth = months[last]!
  const showEveryNth = Math.ceil(months.length / 8)
  const activeIndex = activeMonth ? months.findIndex((m) => m.key === activeMonth) : -1

  /**
   * The SVG scales to its container with the aspect ratio preserved, so a
   * viewBox coordinate maps to CSS pixels through one scale factor. Using
   * viewBox units directly for the tooltip would misplace it vertically at
   * every width but one.
   */
  const toCss = (vx: number, vy: number): { left: number; top: number } => {
    const rendered = svgRef.current?.getBoundingClientRect().width ?? W
    const k = rendered / W
    return { left: vx * k, top: vy * k }
  }

  const hovered = hover !== null ? months[hover] : undefined
  const tip: TooltipState | null =
    hover !== null && hovered
      ? {
          ...toCss(geom.x(hover), geom.y(Math.max(hovered.spend, hovered.income))),
          title: monthLabel(hovered.key),
          rows: [
            { label: 'Spending', value: fmtUSD(hovered.spend), color: seriesColor(0) },
            { label: 'Income', value: fmtUSD(hovered.income), color: seriesColor(1) },
            { label: 'Net', value: fmtUSD(hovered.income - hovered.spend) },
          ],
        }
      : null

  return (
    <div className={c.wrap} ref={wrapRef}>
      <Legend
        items={[
          { label: 'Spending', color: seriesColor(0), kind: 'line' },
          { label: 'Income', color: seriesColor(1), kind: 'line' },
        ]}
      />
      <div className={c.plot}>
      <svg
        ref={svgRef}
        className={c.svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Monthly spending and income"
        onMouseLeave={() => setHover(null)}
      >
        {geom.ticks.map((t) => (
          <g key={t}>
            <line className={c.grid} x1={pad.left} x2={W - pad.right} y1={geom.y(t)} y2={geom.y(t)} />
            <text className={c.tick} x={pad.left - 8} y={geom.y(t)} textAnchor="end" dominantBaseline="middle">
              {fmtCompact(t).replace('$', '')}
            </text>
          </g>
        ))}
        <line className={c.axis} x1={pad.left} x2={W - pad.right} y1={geom.y(0)} y2={geom.y(0)} />

        {months.map((m, i) =>
          i % showEveryNth === 0 || i === last ? (
            <text key={m.key} className={c.tick} x={geom.x(i)} y={H - pad.bottom + 16} textAnchor="middle">
              {monthLabel(m.key)}
            </text>
          ) : null,
        )}

        {activeIndex !== -1 && (
          <>
            <line
              className={c.activeRule}
              x1={geom.x(activeIndex)}
              x2={geom.x(activeIndex)}
              y1={pad.top}
              y2={pad.top + geom.innerH}
            />
            <text
              className={c.activeTag}
              x={geom.x(activeIndex)}
              y={pad.top - 4}
              textAnchor="middle"
            >
              {monthLabel(months[activeIndex]!.key)}
            </text>
          </>
        )}

        {hover !== null && (
          <line className={c.crosshair} x1={geom.x(hover)} x2={geom.x(hover)} y1={pad.top} y2={pad.top + geom.innerH} />
        )}

        <path className={c.line} d={path('income')} stroke={seriesColor(1)} />
        <path className={c.line} d={path('spend')} stroke={seriesColor(0)} />

        {/* End markers: >= 8px across, with a 2px surface ring */}
        <circle className={c.marker} cx={geom.x(last)} cy={geom.y(lastMonth.income)} r={4.5} fill={seriesColor(1)} />
        <circle className={c.marker} cx={geom.x(last)} cy={geom.y(lastMonth.spend)} r={4.5} fill={seriesColor(0)} />

        {hover !== null && hovered && (
          <>
            <circle className={c.marker} cx={geom.x(hover)} cy={geom.y(hovered.income)} r={4.5} fill={seriesColor(1)} />
            <circle className={c.marker} cx={geom.x(hover)} cy={geom.y(hovered.spend)} r={4.5} fill={seriesColor(0)} />
          </>
        )}

        <text className={`${c.markLabel} ${c.markLabelStrong}`} x={geom.x(last) + 10} y={geom.y(lastMonth.spend)} dominantBaseline="middle">
          {fmtCompact(lastMonth.spend)}
        </text>
        <text className={c.markLabel} x={geom.x(last) + 10} y={geom.y(lastMonth.income)} dominantBaseline="middle">
          {fmtCompact(lastMonth.income)}
        </text>

        {/* Hover bands: full-height targets far bigger than the marks, and
            focusable so keyboard users get the same readout as hover. */}
        {months.map((m, i) => {
          const bandW = geom.innerW / Math.max(1, months.length - 1)
          return (
            <rect
              key={`hit-${m.key}`}
              className={c.hit}
              x={geom.x(i) - bandW / 2}
              y={pad.top}
              width={bandW}
              height={geom.innerH}
              tabIndex={0}
              role="button"
              aria-label={`${monthLabel(m.key)}: spent ${fmtUSD(m.spend)}, income ${fmtUSD(m.income)}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            />
          )
        })}
      </svg>
      </div>
      {tip && <Tooltip state={tip} />}
    </div>
  )
}

/**
 * Ticks that CONTAIN the peak. Stopping at the last tick below it puts the
 * top of the series outside the plot area, where it draws over the title.
 */
export function niceTicks(peak: number, count: number): number[] {
  const raw = peak / count
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10
  const steps = Math.max(1, Math.ceil((peak - step * 0.001) / step))
  return Array.from({ length: steps + 1 }, (_, i) => Math.round(i * step))
}

/* ---------------------------------------------------------------------------
 * Spend-to-income ratio - a meter, not a chart. The fill carries severity and
 * the unfilled track is a lighter step of the same ramp.
 * ------------------------------------------------------------------------- */
export function RatioMeter({ ratio }: { ratio: number }) {
  const pct = Math.min(Math.max(ratio, 0), 1.25) / 1.25
  const fill =
    ratio >= 1 ? 'var(--critical)'
    : ratio >= 0.9 ? 'var(--serious)'
    : ratio >= 0.75 ? 'var(--warning)'
    : 'var(--seq-450)'

  return (
    <div>
      <div
        className={c.meterTrack}
        role="meter"
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuemin={0}
        aria-valuemax={125}
        aria-label="Share of income spent"
      >
        <div className={c.meterFill} style={{ width: `${pct * 100}%`, background: fill }} />
      </div>
      <div className={c.meterScale}>
        <span>0%</span><span>50%</span><span>100% of income</span><span>125%</span>
      </div>
    </div>
  )
}
