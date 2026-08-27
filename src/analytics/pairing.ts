import type { Account, Flow, Txn } from '../types'

/**
 * Money moving between your own accounts, found by shape rather than wording.
 *
 * A card payment leaves checking and lands on the card. Both legs must be
 * excluded, because the purchases they settle already counted. Until now that
 * depended entirely on recognising the descriptor, and a bank writes the
 * outbound leg however it likes - "SYNCHRONY BANK CC PYMT", "ACH DEBIT
 * ONLINE PMT", a bare reference number. Miss it and the payment counts as
 * spending ON TOP of the purchases it paid for, which is how a month ends up
 * costing twice what came in.
 *
 * The card side is the reliable one: an issuer always marks its own payment
 * credit. So the confidently-identified leg is used as an anchor and its
 * counterpart is found by amount and date across accounts, no descriptor
 * matching involved.
 *
 * Pairs where NEITHER side was identified are reported, never applied - two
 * unrelated transactions can share an amount, and quietly deciding they are
 * the same money is exactly the kind of guess that makes a total untrustworthy.
 */

const WINDOW_DAYS = 6

const dayGap = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000

const INTERNAL: Flow[] = ['card_payment', 'transfer']

export interface InternalPair {
  outId: string
  inId: string
  flow: Extract<Flow, 'card_payment' | 'transfer'>
  amount: number
  gap: number
  /** Which leg was already identified; the other is the one we reclassified. */
  anchor: 'out' | 'in'
  outLabel: string
  inLabel: string
  outAccountId: string
  inAccountId: string
  date: string
}

export interface SuspectPair {
  outId: string
  inId: string
  amount: number
  gap: number
  outLabel: string
  inLabel: string
  outAccountId: string
  inAccountId: string
  date: string
}

export interface PairingResult {
  txns: Txn[]
  pairs: InternalPair[]
  /** Equal-and-opposite across accounts, but nothing confirmed either leg. */
  suspects: SuspectPair[]
}

const key = (amount: number): string => Math.abs(amount).toFixed(2)

const label = (t: Txn): string => t.merchant || t.description

const isRetargetable = (t: Txn): boolean =>
  t.flowSource !== 'manual' && (t.flow === 'spend' || t.flow === 'income' || t.flow === 'refund')

export function pairInternalMovement(txns: Txn[], accounts: Account[]): PairingResult {
  const kindById = new Map(accounts.map((a) => [a.id, a.kind]))
  const outflows = txns.filter((t) => t.amount > 0.005)
  const inflows = txns.filter((t) => t.amount < -0.005)

  const inflowsByAmount = inflows.reduce((acc, t) => {
    const k = key(t.amount)
    return acc.set(k, [...(acc.get(k) ?? []), t])
  }, new Map<string, Txn[]>())

  const resolveFlow = (a: Txn, b: Txn): InternalPair['flow'] =>
    kindById.get(a.accountId) === 'credit' || kindById.get(b.accountId) === 'credit'
      ? 'card_payment'
      : 'transfer'

  // Greedy one-to-one matching over a small candidate set; the claimed sets are
  // the only mutable state and never escape this function.
  const claimed = new Set<string>()

  const candidatesFor = (out: Txn): Txn[] =>
    (inflowsByAmount.get(key(out.amount)) ?? [])
      .filter(
        (inc) =>
          inc.accountId !== out.accountId &&
          !claimed.has(inc.id) &&
          dayGap(out.date, inc.date) <= WINDOW_DAYS,
      )
      .sort((x, y) => dayGap(out.date, x.date) - dayGap(out.date, y.date))

  const pairs = outflows.flatMap<InternalPair>((out) => {
    if (claimed.has(out.id)) return []
    const outAnchored = INTERNAL.includes(out.flow)
    const match = candidatesFor(out).find(
      (inc) =>
        (outAnchored && isRetargetable(inc)) ||
        (INTERNAL.includes(inc.flow) && isRetargetable(out)) ||
        (outAnchored && INTERNAL.includes(inc.flow)),
    )
    if (!match) return []
    claimed.add(out.id)
    claimed.add(match.id)
    return [{
      outId: out.id,
      inId: match.id,
      flow: resolveFlow(out, match),
      amount: Math.abs(out.amount),
      gap: dayGap(out.date, match.date),
      anchor: outAnchored ? 'out' : 'in',
      outLabel: label(out),
      inLabel: label(match),
      outAccountId: out.accountId,
      inAccountId: match.accountId,
      date: out.date,
    }]
  })

  const suspects = outflows.flatMap<SuspectPair>((out) => {
    if (claimed.has(out.id) || out.flow !== 'spend' || out.flowSource === 'manual') return []
    const match = candidatesFor(out).find((inc) => inc.flow === 'income' || inc.flow === 'refund')
    if (!match) return []
    claimed.add(out.id)
    claimed.add(match.id)
    return [{
      outId: out.id,
      inId: match.id,
      amount: Math.abs(out.amount),
      gap: dayGap(out.date, match.date),
      outLabel: label(out),
      inLabel: label(match),
      outAccountId: out.accountId,
      inAccountId: match.accountId,
      date: out.date,
    }]
  })

  const assigned = new Map(
    pairs.flatMap((p) => [
      [p.outId, p.flow] as const,
      [p.inId, p.flow] as const,
    ]),
  )

  return {
    txns: txns.map((t) => {
      const flow = assigned.get(t.id)
      if (!flow || t.flow === flow) return t
      return {
        ...t,
        flow,
        ...(t.categorySource === 'manual'
          ? {}
          : {
              category: flow === 'card_payment' ? 'Card Payments' : 'Transfers',
              categorySource: 'rule' as const,
            }),
      }
    }),
    pairs,
    suspects,
  }
}
