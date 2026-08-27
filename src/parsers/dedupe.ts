import type { Txn } from '../types'

/**
 * Two separate jobs that both look like "de-duplication" but pull in opposite
 * directions.
 *
 * Within ONE file, two rows that look identical are usually two real purchases
 * - the same coffee twice on the same morning. Those must both survive, so the
 * repeat gets an occurrence suffix on its id and stops colliding.
 *
 * Across DIFFERENT files, the same transaction can arrive worded differently:
 * a PDF statement prints "TRADER JOES #518" where the CSV prints
 * "CHECKCARD 0801 TRADER JOE'S #518 BROOKLYN NY". Same account, same amount,
 * same day, no shared id - so an exact-id check misses it and every row counts
 * twice. Those are matched on shape instead.
 */

const STOP = new Set([
  'the', 'and', 'for', 'inc', 'llc', 'ltd', 'com', 'usa', 'pos', 'debit',
  'card', 'purchase', 'checkcard', 'recurring', 'pending', 'ach', 'des',
  'indn', 'ppd', 'ccd', 'web', 'tel', 'ref',
])

const tokensOf = (t: Txn): Set<string> =>
  new Set(
    `${t.merchant} ${t.description}`
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOP.has(w)),
  )

const jaccard = (a: Set<string>, b: Set<string>): number => {
  const overlap = [...a].filter((w) => b.has(w)).length
  const union = a.size + b.size - overlap
  return union === 0 ? 0 : overlap / union
}

const oneContainsOther = (a: Set<string>, b: Set<string>): boolean => {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a]
  return small.size > 0 && [...small].every((w) => big.has(w))
}

const dayGap = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000

/** Same account and same cent - the only rows worth comparing in detail. */
const bucketKey = (t: Txn): string => `${t.accountId}|${t.amount.toFixed(2)}`

/**
 * Does this pair describe one transaction seen twice?
 *
 * The tolerance widens with how well the wording agrees and narrows as the
 * dates drift apart, because two same-priced visits to one merchant in the
 * same week are real and must not be folded together.
 */
function looksLikeSameTxn(a: Txn, b: Txn): boolean {
  if (a.sourceFile === b.sourceFile) return false
  const gap = dayGap(a.date, b.date)
  if (gap > 4) return false

  const ta = tokensOf(a)
  const tb = tokensOf(b)
  if (ta.size === 0 && tb.size === 0) return gap === 0
  if (oneContainsOther(ta, tb)) return true
  return jaccard(ta, tb) >= (gap === 0 ? 0.34 : 0.6)
}

/**
 * A row read from a PDF layout loses to the same row read from a CSV export:
 * the CSV keeps the full descriptor, which every rule downstream matches on.
 */
const better = (a: Txn, b: Txn): Txn => {
  if (a.confidence !== b.confidence) return a.confidence === 'high' ? a : b
  return a.description.length >= b.description.length ? a : b
}

/**
 * Give repeated ids within one parse result an occurrence suffix, so two real
 * identical purchases are two rows rather than one.
 */
export function disambiguate(txns: Txn[]): Txn[] {
  const seen = new Map<string, number>()
  return txns.map((t) => {
    const n = (seen.get(t.id) ?? 0) + 1
    seen.set(t.id, n)
    return n === 1 ? t : { ...t, id: `${t.id}#${n}` }
  })
}

export interface DuplicateNote {
  date: string
  amount: number
  accountId: string
  kept: string
  dropped: string
  keptSource: string
  droppedSource: string
  kind: 'exact' | 'near'
}

export interface MergeResult {
  merged: Txn[]
  added: number
  duplicates: number
  notes: DuplicateNote[]
}

/**
 * Merge new rows into the ledger.
 *
 * This matters more than it looks: statement periods overlap, people
 * re-download the same month twice, and a PDF and a CSV of one statement say
 * the same thing in different words. Without this the spend total silently
 * doubles.
 */
export function mergeTxns(existing: Txn[], incoming: Txn[]): MergeResult {
  const byId = new Map(existing.map((t) => [t.id, t]))
  const buckets = existing.reduce((acc, t) => {
    const key = bucketKey(t)
    return acc.set(key, [...(acc.get(key) ?? []), t])
  }, new Map<string, Txn[]>())

  const notes: DuplicateNote[] = []
  const replacements = new Map<string, Txn>()

  const fresh = incoming.filter((t) => {
    const exact = byId.get(t.id)
    if (exact) {
      notes.push(noteFor(exact, t, 'exact'))
      return false
    }
    const near = (buckets.get(bucketKey(t)) ?? []).find((x) => looksLikeSameTxn(x, t))
    if (near) {
      const winner = better(near, t)
      if (winner !== near) replacements.set(near.id, { ...t, id: near.id })
      notes.push(noteFor(winner, winner === near ? t : near, 'near'))
      return false
    }
    byId.set(t.id, t)
    buckets.set(bucketKey(t), [...(buckets.get(bucketKey(t)) ?? []), t])
    return true
  })

  const kept = existing.map((t) => replacements.get(t.id) ?? t)
  const merged = [...kept, ...fresh].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0,
  )

  return { merged, added: fresh.length, duplicates: notes.length, notes }
}

const noteFor = (kept: Txn, dropped: Txn, kind: DuplicateNote['kind']): DuplicateNote => ({
  date: dropped.date,
  amount: dropped.amount,
  accountId: dropped.accountId,
  kept: kept.description,
  dropped: dropped.description,
  keptSource: kept.sourceFile,
  droppedSource: dropped.sourceFile,
  kind,
})
