import type { Txn } from '../types'
import { cents } from '../lib/money'
import { canonicalMerchant } from '../categorize/lexicon'

/**
 * Charges that come back.
 *
 * Nobody keeps a list of what they subscribed to, and the cost of a
 * subscription is never the number on the receipt - it is that number twelve
 * times. This finds what is billing you on a rhythm and states the annual
 * figure, which is the one that changes minds.
 *
 * The hard part is that the common case is one or two statements, which is not
 * enough history to measure a rhythm. So there are two grades of answer and
 * they are never mixed:
 *
 *   observed - the rhythm was actually measured across charges
 *   likely   - seen once, in a category that bills monthly by its nature
 *
 * A guess presented as a measurement is worse than no answer, so "likely"
 * items say so wherever they appear.
 */

export type Cadence = 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'yearly'

export interface Recurring {
  merchant: string
  category: string
  /** The amount to expect next time: the median charge. */
  typical: number
  /** Normalised to a month, so a yearly charge can sit beside a monthly one. */
  perMonth: number
  perYear: number
  cadence: Cadence
  charges: number
  firstSeen: string
  lastSeen: string
  /**
   * True when the amount moves between charges. A flat plan bills the same
   * figure every time, so any real movement means a metered bill, and the
   * "typical" number is an expectation rather than a promise.
   */
  variable: boolean
  /** Measured across charges, or inferred from what kind of thing it is. */
  basis: 'observed' | 'likely'
  txnIds: string[]
}

/**
 * Things that bill on a schedule by their nature, and so need only two
 * sightings rather than three. Health is deliberately absent: it covers
 * pharmacies and drugstores, where a monthly visit is a habit rather than a
 * plan, and premiums land under Insurance anyway.
 */
const RECURRING_BY_NATURE = new Set([
  'Subscriptions', 'Utilities', 'Insurance', 'Housing', 'Education',
])

/**
 * Things that essentially never are a subscription. A fortnightly grocery run
 * is a habit, not a plan, and calling it a subscription makes the whole panel
 * untrustworthy. These are admitted only when the charge is identical every
 * time, which is what an actual meal-kit or delivery plan looks like.
 */
const RARELY_RECURRING = new Set([
  'Groceries', 'Dining', 'Cash & ATM', 'Shopping', 'Travel', 'Entertainment',
  'Personal Care', 'Gifts & Donations', 'Uncategorized',
])

const DAY = 86_400_000
const daysBetween = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY

const CADENCES: { cadence: Cadence; period: number; tolerance: number; perYear: number }[] = [
  { cadence: 'weekly', period: 7, tolerance: 2, perYear: 52 },
  { cadence: 'fortnightly', period: 14, tolerance: 3, perYear: 26 },
  { cadence: 'monthly', period: 30.44, tolerance: 6, perYear: 12 },
  { cadence: 'quarterly', period: 91.3, tolerance: 12, perYear: 4 },
  { cadence: 'yearly', period: 365, tolerance: 30, perYear: 1 },
]

const PER_YEAR: Record<Cadence, number> = {
  weekly: 52, fortnightly: 26, monthly: 12, quarterly: 4, yearly: 1,
}

/**
 * Housing covers both the rent cheque and a trip to the hardware store. Only
 * the first is a commitment, and the descriptor is what tells them apart.
 */
const HOUSING_COMMITMENT =
  /\b(rent|mortgage|hoa|lease|apartment|apt\b|realty|property|landlord|storage|condo)/i

const looksCommitted = (category: string, t: Txn): boolean => {
  if (category === 'Subscriptions' || category === 'Utilities' || category === 'Insurance') return true
  if (category === 'Housing') return HOUSING_COMMITMENT.test(`${t.description} ${t.merchant}`)
  return false
}

const median = (xs: number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

const build = (
  rows: Txn[],
  cadence: Cadence,
  typical: number,
  spread: number,
  basis: Recurring['basis'],
): Recurring => {
  const first = rows[0]!
  const last = rows[rows.length - 1]!
  return {
    merchant: canonicalMerchant(first.merchant, first.description),
    category: last.category,
    typical: cents(typical),
    perMonth: cents((typical * PER_YEAR[cadence]) / 12),
    perYear: cents(typical * PER_YEAR[cadence]),
    cadence,
    charges: rows.length,
    firstSeen: first.date,
    lastSeen: last.date,
    variable: typical > 0 && spread / typical > 0.02,
    basis,
    txnIds: rows.map((t) => t.id),
  }
}

export function findRecurring(txns: Txn[]): Recurring[] {
  const spend = txns.filter((t) => t.flow === 'spend' && t.amount > 0)

  const groups = spend.reduce((acc, t) => {
    const key = canonicalMerchant(t.merchant, t.description).toLowerCase()
    return acc.set(key, [...(acc.get(key) ?? []), t])
  }, new Map<string, Txn[]>())

  return [...groups.values()]
    .flatMap<Recurring>((rows) => {
      const byDate = [...rows].sort((a, b) => (a.date < b.date ? -1 : 1))
      const category = byDate[byDate.length - 1]!.category
      const amounts = byDate.map((t) => t.amount)
      const typical = median(amounts)
      if (typical <= 0) return []
      const spread = Math.max(...amounts) - Math.min(...amounts)
      const drift = spread / typical
      const byNature = RECURRING_BY_NATURE.has(category)
      const rarely = RARELY_RECURRING.has(category)

      if (byDate.length >= 2) {
        const gaps = byDate.slice(1).map((t, i) => daysBetween(byDate[i]!.date, t.date))
        // Two charges on the same day are one purchase split, not a rhythm.
        if (gaps.some((g) => g < 1)) return []

        const match = CADENCES.find((c) => Math.abs(median(gaps) - c.period) <= c.tolerance)
        if (match && !gaps.some((g) => Math.abs(g - match.period) > match.tolerance * 1.6)) {
          // A bill that swings by more than half its own size is not a plan.
          const stable = drift <= 0.5
          // Habits look like rhythms. Only an identical charge gets through.
          const admissible = rarely ? drift <= 0.02 : stable
          const enoughEvidence = byDate.length >= 3 || byNature
          if (admissible && enoughEvidence) {
            return [build(byDate, match.cadence, typical, spread, 'observed')]
          }
        }
      }

      // One sighting. With a single statement there is no rhythm to measure,
      // and rent, the power bill and the insurance premium are the largest
      // committed things a person has - leaving them out would make the
      // commitment figure useless in exactly the common case. So a lone charge
      // counts when the kind of thing it is bills monthly, and it is labelled
      // as a guess everywhere it appears.
      if (byDate.length === 1 && looksCommitted(category, byDate[0]!)) {
        return [build(byDate, 'monthly', typical, 0, 'likely')]
      }
      return []
    })
    .sort((a, b) =>
      a.basis === b.basis ? b.perMonth - a.perMonth : a.basis === 'observed' ? -1 : 1,
    )
}

export const CADENCE_LABEL: Record<Cadence, string> = {
  weekly: 'Weekly',
  fortnightly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Every 3 months',
  yearly: 'Yearly',
}
