import type { AccountTotal } from '../analytics/aggregate'
import type { MonthSummary, Mover } from '../analytics/summary'
import type { Recurring } from '../analytics/recurring'
import { CADENCE_LABEL } from '../analytics/recurring'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import { categoryColor } from './palette'
import s from './summary.module.scss'

/**
 * The split that means something without a budget: what was decided for you
 * against what you chose. Two numbers, one bar, no jargon.
 */
export function EssentialSplit({ summary }: { summary: MonthSummary }) {
  const { essentials, lifestyle, spend, essentialShare } = summary
  if (spend <= 0) return <p className={s.empty}>Nothing spent this month.</p>

  const pct = Math.round((essentialShare ?? 0) * 100)

  return (
    <div className={s.split}>
      <p className={s.splitLede}>
        <strong>{pct}%</strong> of what you spent was on things you have to pay for.
      </p>

      <div className={s.splitTrack} role="img" aria-label={`${pct}% essentials, ${100 - pct}% lifestyle`}>
        <span className={s.splitEssential} style={{ width: `${pct}%` }} />
        <span className={s.splitLifestyle} style={{ width: `${100 - pct}%` }} />
      </div>

      <div className={s.splitLegend}>
        <SplitColumn
          tone="essential"
          label="Have to"
          total={essentials}
          rows={summary.slices.filter((x) => x.essential).slice(0, 4)}
        />
        <SplitColumn
          tone="lifestyle"
          label="Chose to"
          total={lifestyle}
          rows={summary.slices.filter((x) => !x.essential).slice(0, 4)}
        />
      </div>

      {summary.dailyAverage > 0 && (
        <p className={s.splitFoot}>
          On the days you spent anything, it averaged{' '}
          <strong>{fmtUSD0(summary.dailyAverage)}</strong>.
          {summary.busiestDay && (
            <> Your heaviest day was <strong>{fmtUSD0(summary.busiestDay.amount)}</strong>.</>
          )}
        </p>
      )}
    </div>
  )
}

function SplitColumn({
  tone, label, total, rows,
}: {
  tone: 'essential' | 'lifestyle'
  label: string
  total: number
  rows: { label: string; amount: number }[]
}) {
  return (
    <div className={s.splitCell}>
      <span
        className={`${s.splitDot} ${tone === 'essential' ? s.dotEssential : s.dotLifestyle}`}
        aria-hidden="true"
      />
      <span className={s.splitLabel}>{label}</span>
      <span className={s.splitValue}>{fmtUSD0(total)}</span>
      <ul className={s.splitList}>
        {rows.map((r) => (
          <li key={r.label} className={s.splitListRow}>
            <span className={s.splitListName}>{r.label}</span>
            <span className={s.splitListValue}>{fmtUSD0(r.amount)}</span>
          </li>
        ))}
        {rows.length === 0 && <li className={s.splitListRow}><span className={s.splitListName}>Nothing here</span></li>}
      </ul>
    </div>
  )
}

/**
 * Which card or account the month actually ran through. The base case is one
 * checking statement and one card statement, and seeing them side by side is
 * most of the reason for putting them in together.
 */
export function PaidWith({
  accounts, colorFor, total,
}: {
  accounts: AccountTotal[]
  colorFor: (id: string) => string
  total: number
}) {
  if (accounts.length === 0) return null

  return (
    <div className={s.paidWith}>
      <div className={s.paidTrack} role="img" aria-label="Share of spending by account">
        {accounts.map((acct) => (
          <span
            key={acct.accountId}
            className={s.paidSeg}
            style={{
              width: `${Math.max((acct.amount / Math.max(total, 0.01)) * 100, 1.5)}%`,
              background: colorFor(acct.accountId),
            }}
            title={`${acct.label}: ${fmtUSD(acct.amount)}`}
          />
        ))}
      </div>
      <ul className={s.paidLegend}>
        {accounts.map((acct) => (
          <li key={acct.accountId} className={s.paidItem}>
            <span className={s.paidDot} style={{ background: colorFor(acct.accountId) }} aria-hidden="true" />
            <span className={s.paidName}>{acct.label}</span>
            <span className={s.paidValue}>{fmtUSD0(acct.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * What is already spoken for.
 *
 * The useful number is not the list, it is the share: how much of the month
 * was committed before it began. Somebody looking at "I spent $5,392" can do
 * nothing with it; somebody looking at "$3,021 of that was already committed"
 * knows exactly which half of their spending is even negotiable.
 */
export function RecurringPanel({
  items, monthSpend, onSelect,
}: {
  items: Recurring[]
  /** This month's spending, to express the commitment as a share of it. */
  monthSpend: number
  onSelect?: (merchant: string) => void
}) {
  if (items.length === 0) {
    return (
      <p className={s.empty}>
        Nothing is billing you on a regular rhythm yet. Import a few months and
        subscriptions start showing up here.
      </p>
    )
  }

  const observed = items.filter((r) => r.basis === 'observed')
  const likely = items.filter((r) => r.basis === 'likely')
  const counted = observed.length > 0 ? observed : likely
  const perMonth = counted.reduce((sum, r) => sum + r.perMonth, 0)
  const perYear = counted.reduce((sum, r) => sum + r.perYear, 0)

  const Row = (r: Recurring) => (
    <li key={r.merchant} className={s.recurringRow}>
      <span className={s.recDot} style={{ background: categoryColor(r.category) }} aria-hidden="true" />
      <button
        type="button"
        className={s.recName}
        onClick={onSelect ? () => onSelect(r.merchant) : undefined}
        disabled={!onSelect}
      >
        {r.merchant}
      </button>
      <span className={s.recCadence}>
        {r.basis === 'likely' ? 'Seen once' : CADENCE_LABEL[r.cadence]}
        {r.variable && <span className={s.recVaries}> · varies</span>}
      </span>
      <span className={s.recAmount}>
        {r.variable ? '~' : ''}{fmtUSD(r.typical)}
      </span>
      <span className={s.recYear}>{fmtUSD0(r.perYear)}/yr</span>
    </li>
  )

  const share = monthSpend > 0 ? Math.min(perMonth / monthSpend, 1) : null

  return (
    <div className={s.recurring}>
      <div className={s.recurringHead}>
        <div>
          <span className={s.bigFigure}>{fmtUSD0(perMonth)}</span>
          <span className={s.bigCaption}>
            a month, committed before it started
          </span>
        </div>
        <div className={s.recurringAside}>
          <span className={s.asideValue}>{fmtUSD0(perYear)}</span>
          <span className={s.asideLabel}>a year</span>
        </div>
      </div>

      {share !== null && (
        <div className={s.commitBlock}>
          <div className={s.commitTrack} role="img" aria-label={`${Math.round(share * 100)} per cent of spending is committed`}>
            <span className={s.commitFill} style={{ width: `${share * 100}%` }} />
          </div>
          <p className={s.commitNote}>
            <strong>{Math.round(share * 100)}%</strong> of what you spent this month was
            already spoken for. The rest is the part you can actually move.
          </p>
        </div>
      )}

      {observed.length > 0 && <ul className={s.recurringList}>{observed.slice(0, 8).map(Row)}</ul>}

      {likely.length > 0 && (
        <div className={s.likely}>
          <p className={s.likelyNote}>
            {observed.length > 0 ? 'Also seen' : 'Seen'} once each. These look like
            subscriptions from what they are, but one statement cannot show a rhythm —
            import another month to confirm.
          </p>
          <ul className={s.recurringList}>{likely.slice(0, 8).map(Row)}</ul>
        </div>
      )}
    </div>
  )
}

/** What actually changed since last month, in the order that matters. */
export function MoversPanel({
  movers, prevLabel, onSelect,
}: {
  movers: Mover[]
  prevLabel: string
  onSelect?: (category: string) => void
}) {
  const shown = movers.slice(0, 6)
  if (shown.length === 0) {
    return <p className={s.empty}>Nothing moved much against {prevLabel}.</p>
  }

  const peak = Math.max(...shown.map((m) => Math.abs(m.delta)), 1)

  return (
    <ul className={s.movers}>
      {shown.map((m) => {
        const up = m.delta > 0
        return (
          <li key={m.label} className={s.moverRow}>
            <button
              type="button"
              className={s.moverName}
              onClick={onSelect ? () => onSelect(m.label) : undefined}
              disabled={!onSelect}
            >
              {m.label}
            </button>
            <span className={s.moverTrack} aria-hidden="true">
              <span className={s.moverAxis} />
              <span
                className={up ? s.moverUp : s.moverDown}
                style={{
                  width: `${(Math.abs(m.delta) / peak) * 50}%`,
                  ...(up ? { left: '50%' } : { right: '50%' }),
                }}
              />
            </span>
            <span className={`${s.moverDelta} ${up ? s.deltaUp : s.deltaDown}`}>
              {up ? '+' : '−'}{fmtUSD0(Math.abs(m.delta))}
            </span>
            <span className={s.moverThen}>
              {fmtUSD0(m.prev)} → {fmtUSD0(m.now)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** The handful of places that took the most. */
export function TopMerchants({
  items, onSelect,
}: {
  items: { label: string; amount: number; count: number }[]
  onSelect?: (label: string) => void
}) {
  if (items.length === 0) return <p className={s.empty}>Nothing to rank yet.</p>
  const peak = Math.max(...items.map((m) => m.amount), 1)

  return (
    <ul className={s.merchants}>
      {items.map((m) => (
        <li key={m.label} className={s.merchantRow}>
          <button
            type="button"
            className={s.merchantName}
            onClick={onSelect ? () => onSelect(m.label) : undefined}
            disabled={!onSelect}
          >
            {m.label}
          </button>
          <span className={s.merchantTrack} aria-hidden="true">
            <span className={s.merchantFill} style={{ width: `${(m.amount / peak) * 100}%` }} />
          </span>
          <span className={s.merchantCount}>{m.count}×</span>
          <span className={s.merchantValue}>{fmtUSD0(m.amount)}</span>
        </li>
      ))}
    </ul>
  )
}
