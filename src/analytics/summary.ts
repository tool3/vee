import type { Txn } from '../types'
import { cents } from '../lib/money'
import { isEssential } from '../categorize/categories'
import { canonicalMerchant } from '../categorize/lexicon'

/**
 * The executive read of one month.
 *
 * Everything here answers a question somebody actually asks out loud - how did
 * I do, what did I choose versus what was decided for me, when did the money
 * go, what is the one thing that changed. Nothing here exists because it was
 * easy to compute.
 */

export interface Slice {
  label: string
  amount: number
  share: number
  count: number
  essential: boolean
}

export interface Day {
  date: string
  /** 0 = Sunday, to line the grid up with a calendar. */
  weekday: number
  amount: number
  count: number
  /** Outside the selected month, so the grid can pad to whole weeks. */
  outside: boolean
}

export interface RunwayPoint {
  date: string
  /** Money in minus money out, from the first of the month to this day. */
  left: number
}

export interface Mover {
  label: string
  now: number
  prev: number
  delta: number
}

export interface MonthSummary {
  monthKey: string | null
  income: number
  salary: number
  spend: number
  kept: number
  /** Share of income spent. Null when nothing came in. */
  ratio: number | null
  essentials: number
  lifestyle: number
  /** Essentials as a share of spending. */
  essentialShare: number | null
  slices: Slice[]
  days: Day[]
  busiestDay: Day | null
  dailyAverage: number
  biggest: Txn | null
  topMerchants: { label: string; amount: number; count: number }[]
  movers: Mover[]
  /** Running total of what was left, day by day through the month. */
  runway: RunwayPoint[]
  /** The day the running total first went below zero, if it ever did. */
  ranOutOn: string | null
  txnCount: number
}

const monthKeyOf = (iso: string): string => iso.slice(0, 7)

const lastDayOf = (key: string): number =>
  new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate()

const weekdayOf = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay()

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * Whole weeks covering the month, so the calendar has no ragged first row.
 * Padding days are marked rather than dropped - a grid missing its corners
 * reads as missing data.
 */
function calendarDays(monthKey: string, spendByDate: Map<string, { amount: number; count: number }>): Day[] {
  const last = lastDayOf(monthKey)
  const inMonth = Array.from({ length: last }, (_, i) => `${monthKey}-${pad(i + 1)}`)
  const leading = weekdayOf(inMonth[0]!)
  const trailing = (6 - weekdayOf(inMonth[last - 1]!) + 7) % 7

  const shift = (iso: string, by: number): string => {
    const d = new Date(`${iso}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + by)
    return d.toISOString().slice(0, 10)
  }

  const before = Array.from({ length: leading }, (_, i) => shift(inMonth[0]!, i - leading))
  const after = Array.from({ length: trailing }, (_, i) => shift(inMonth[last - 1]!, i + 1))

  return [...before, ...inMonth, ...after].map((date) => {
    const hit = spendByDate.get(date)
    return {
      date,
      weekday: weekdayOf(date),
      amount: cents(hit?.amount ?? 0),
      count: hit?.count ?? 0,
      outside: monthKeyOf(date) !== monthKey,
    }
  })
}

/**
 * What was left, day by day.
 *
 * The hero bar says how much and on what; it cannot say when, because it is
 * ordered by size. Running the month forward one day at a time is what turns
 * "you spent more than came in" into "you ran out on the 23rd" - which is the
 * form of the sentence somebody can actually do something about next month.
 */
function runwayFor(monthKey: string | null, txns: Txn[]): RunwayPoint[] {
  if (!monthKey) return []
  const last = lastDayOf(monthKey)
  const perDay = txns.reduce((acc, t) => {
    if (t.flow === 'income') return acc.set(t.date, (acc.get(t.date) ?? 0) + -t.amount)
    if (t.flow === 'spend' || t.flow === 'refund') return acc.set(t.date, (acc.get(t.date) ?? 0) - t.amount)
    return acc
  }, new Map<string, number>())

  return Array.from({ length: last }, (_, i) => `${monthKey}-${pad(i + 1)}`)
    .reduce<RunwayPoint[]>((acc, date) => {
      const previous = acc.length > 0 ? acc[acc.length - 1]!.left : 0
      return [...acc, { date, left: cents(previous + (perDay.get(date) ?? 0)) }]
    }, [])
}

export function summarize(
  txns: Txn[],
  monthKey: string | null,
  previous: Txn[] = [],
): MonthSummary {
  const spendRows = txns.filter((t) => t.flow === 'spend' || t.flow === 'refund')
  const incomeRows = txns.filter((t) => t.flow === 'income')

  const income = cents(incomeRows.reduce((s, t) => s + -t.amount, 0))
  const salary = cents(incomeRows.filter((t) => t.salary).reduce((s, t) => s + -t.amount, 0))
  const spend = cents(spendRows.reduce((s, t) => s + t.amount, 0))

  const byCategory = spendRows.reduce((acc, t) => {
    const prev = acc.get(t.category) ?? { amount: 0, count: 0 }
    return acc.set(t.category, { amount: prev.amount + t.amount, count: prev.count + 1 })
  }, new Map<string, { amount: number; count: number }>())

  const slices: Slice[] = [...byCategory.entries()]
    .map(([label, v]) => ({
      label,
      amount: cents(v.amount),
      count: v.count,
      share: spend > 0 ? v.amount / spend : 0,
      essential: isEssential(label),
    }))
    .filter((s) => s.amount > 0.005)
    .sort((a, b) => b.amount - a.amount)

  const essentials = cents(slices.filter((s) => s.essential).reduce((s, x) => s + x.amount, 0))

  const spendByDate = spendRows.reduce((acc, t) => {
    const prev = acc.get(t.date) ?? { amount: 0, count: 0 }
    return acc.set(t.date, { amount: prev.amount + t.amount, count: prev.count + 1 })
  }, new Map<string, { amount: number; count: number }>())

  const days = monthKey ? calendarDays(monthKey, spendByDate) : []
  const inMonthDays = days.filter((d) => !d.outside)
  const busiestDay = inMonthDays.reduce<Day | null>(
    (best, d) => (best === null || d.amount > best.amount ? d : best),
    null,
  )
  const spentOn = inMonthDays.filter((d) => d.amount > 0)

  const merchants = spendRows
    .filter((t) => t.amount > 0)
    .reduce((acc, t) => {
      const label = canonicalMerchant(t.merchant, t.description)
      const key = label.toLowerCase()
      const prev = acc.get(key) ?? { label, amount: 0, count: 0 }
      return acc.set(key, { label, amount: prev.amount + t.amount, count: prev.count + 1 })
    }, new Map<string, { label: string; amount: number; count: number }>())

  const prevByCategory = previous
    .filter((t) => t.flow === 'spend' || t.flow === 'refund')
    .reduce((acc, t) => acc.set(t.category, (acc.get(t.category) ?? 0) + t.amount), new Map<string, number>())

  const movers: Mover[] = previous.length === 0
    ? []
    : [...new Set([...byCategory.keys(), ...prevByCategory.keys()])]
        .map((label) => {
          const now = cents(byCategory.get(label)?.amount ?? 0)
          const prev = cents(prevByCategory.get(label) ?? 0)
          return { label, now, prev, delta: cents(now - prev) }
        })
        .filter((m) => Math.abs(m.delta) >= 1)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))

  const runway = runwayFor(monthKey, txns)
  // Only after money has actually arrived can it run out; a month that opens in
  // the red because pay lands on the 3rd has not "run out" on the 1st.
  const firstIncome = runway.findIndex((p) => p.left > 0)
  const ranOut = firstIncome === -1
    ? null
    : runway.slice(firstIncome).find((p) => p.left < 0)?.date ?? null

  return {
    monthKey,
    income,
    salary,
    spend,
    kept: cents(income - spend),
    ratio: income > 0 ? spend / income : null,
    essentials,
    lifestyle: cents(spend - essentials),
    essentialShare: spend > 0 ? essentials / spend : null,
    slices,
    days,
    busiestDay: busiestDay && busiestDay.amount > 0 ? busiestDay : null,
    dailyAverage: spentOn.length > 0 ? cents(spend / spentOn.length) : 0,
    biggest: spendRows
      .filter((t) => t.amount > 0)
      .reduce<Txn | null>((best, t) => (best === null || t.amount > best.amount ? t : best), null),
    topMerchants: [...merchants.values()]
      .map((m) => ({ ...m, amount: cents(m.amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6),
    movers,
    runway,
    ranOutOn: ranOut,
    txnCount: txns.length,
  }
}
