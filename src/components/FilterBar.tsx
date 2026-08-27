import type { Account } from '../types'
import type { Filters } from '../state/useLedger'
import { monthLabel } from '../lib/dates'
import { Button, Chip } from './ui'
import s from './FilterBar.module.scss'

export function FilterBar({
  filters, setFilters, accounts, colorFor, dateRange, shownCount, totalCount, months,
}: {
  filters: Filters
  setFilters: (f: Filters) => void
  accounts: Account[]
  colorFor: (id: string) => string
  dateRange: { from: string; to: string } | null
  shownCount: number
  totalCount: number
  /** Month keys available across the whole import, newest first. */
  months: string[]
}) {
  const patch = (p: Partial<Filters>) => setFilters({ ...filters, ...p })

  const preset = (months: number) => {
    if (!dateRange) return
    const end = new Date(`${dateRange.to}T00:00:00`)
    const start = new Date(end)
    start.setMonth(start.getMonth() - months)
    patch({ from: start.toISOString().slice(0, 10), to: dateRange.to })
  }

  const toggleAccount = (id: string) => {
    const has = filters.accountIds.includes(id)
    patch({ accountIds: has ? filters.accountIds.filter((x) => x !== id) : [...filters.accountIds, id] })
  }

  /** The month currently framed, if from/to happen to bracket exactly one. */
  const activeMonth =
    filters.from && filters.to && filters.from.slice(0, 7) === filters.to.slice(0, 7)
      ? filters.from.slice(0, 7)
      : ''

  const dirty =
    filters.from || filters.to || filters.accountIds.length || filters.categories.length || filters.query

  return (
    <div className={s.bar}>
      <div className={s.group}>
        <label className={s.label} htmlFor="from">From</label>
        <input
          id="from" className={s.date} type="date" value={filters.from}
          min={dateRange?.from} max={dateRange?.to}
          onChange={(e) => patch({ from: e.target.value })}
        />
        <label className={s.label} htmlFor="to">To</label>
        <input
          id="to" className={s.date} type="date" value={filters.to}
          min={dateRange?.from} max={dateRange?.to}
          onChange={(e) => patch({ to: e.target.value })}
        />
      </div>

      <div className={s.group}>
        <label className={s.label} htmlFor="month">Month</label>
        <select
          id="month"
          className={s.input}
          value={activeMonth}
          onChange={(e) => {
            const key = e.target.value
            if (!key) { patch({ from: '', to: '' }); return }
            patch({ from: monthStart(key), to: monthEnd(key) })
          }}
        >
          <option value="">All months</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
      </div>

      <div className={s.group}>
        <Button variant="ghost" onClick={() => preset(1)}>1M</Button>
        <Button variant="ghost" onClick={() => preset(3)}>3M</Button>
        <Button variant="ghost" onClick={() => preset(12)}>12M</Button>
        <Button variant="ghost" onClick={() => patch({ from: '', to: '' })}>All</Button>
      </div>

      <span className={s.divider} aria-hidden="true" />

      <div className={s.group}>
        {accounts.map((a) => (
          <Chip
            key={a.id}
            active={filters.accountIds.includes(a.id)}
            onClick={() => toggleAccount(a.id)}
            color={colorFor(a.id)}
          >
            {a.label}
          </Chip>
        ))}
      </div>

      <input
        className={s.search}
        type="search"
        placeholder="Search merchant or category…"
        value={filters.query}
        onChange={(e) => patch({ query: e.target.value })}
        aria-label="Search transactions"
      />

      <span className={s.spacer} />

      <span className={s.count}>
        {shownCount === totalCount
          ? `${totalCount.toLocaleString()} rows`
          : `${shownCount.toLocaleString()} of ${totalCount.toLocaleString()} rows`}
      </span>

      {dirty ? (
        <Button
          variant="ghost"
          onClick={() => setFilters({ from: '', to: '', accountIds: [], categories: [], query: '' })}
        >
          Clear
        </Button>
      ) : null}
    </div>
  )
}

const monthStart = (key: string): string => `${key}-01`

const monthEnd = (key: string): string => {
  const y = +key.slice(0, 4)
  const m = +key.slice(5, 7)
  // Day 0 of the next month is the last day of this one.
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${key}-${String(last).padStart(2, '0')}`
}
