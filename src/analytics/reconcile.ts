import type { Account, Flow, Txn } from '../types'
import { cents } from '../lib/money'

/**
 * The audit trail behind the headline numbers.
 *
 * Every dollar in the import lands in exactly one bucket here, and each bucket
 * says plainly whether it counted as spending. A total nobody can take apart
 * is a total nobody should believe, and "spent twice what I earned" is the
 * kind of claim that has to be checkable line by line.
 */

export interface FlowBucket {
  flow: Flow
  label: string
  explanation: string
  counts: boolean
  count: number
  /**
   * For a bucket that counts, the signed total. For one that does not, only
   * the outbound leg — netting a transfer's two legs against each other would
   * report roughly zero and tell you nothing about how much moved.
   */
  amount: number
}

const BUCKETS: { flow: Flow; label: string; explanation: string; counts: boolean }[] = [
  {
    flow: 'spend',
    label: 'Spending',
    explanation: 'Money out to someone else. Counts.',
    counts: true,
  },
  {
    flow: 'refund',
    label: 'Refunds',
    explanation: 'Money back from a merchant. Subtracted from spending.',
    counts: true,
  },
  {
    flow: 'income',
    label: 'Money in',
    explanation: 'Pay, interest, and anything else that arrived from outside.',
    counts: true,
  },
  {
    flow: 'card_payment',
    label: 'Card payments',
    explanation: 'Paying a card bill. Never counts — the purchases it settles already did. Shown as the money that left.',
    counts: false,
  },
  {
    flow: 'transfer',
    label: 'Transfers',
    explanation: 'Between your own accounts. Never counts — the money is still yours. Shown as the money that left.',
    counts: false,
  },
]

export interface AccountBalance {
  accountId: string
  label: string
  kind: Account['kind']
  /** Spending minus refunds charged to this account. */
  charges: number
  /** Card payments that landed ON this card. */
  paymentsIn: number
  /** Card payments that left this account to pay a card. */
  paymentsOut: number
  transfersIn: number
  transfersOut: number
  income: number
  /**
   * Cards only: charges the import has, minus payments the import has seen.
   * A big number in either direction means one side of the picture is missing.
   */
  unsettled: number | null
}

export interface Reconciliation {
  buckets: FlowBucket[]
  accounts: AccountBalance[]
  netSpend: number
  income: number
  excludedTotal: number
  uncategorized: { count: number; amount: number }
  /** Deposits that arrived but matched no employer — counted, but as a guess. */
  unidentifiedIncome: { count: number; amount: number }
  lowConfidence: number
  txnCount: number
}

const sum = (xs: number[]): number => cents(xs.reduce((a, b) => a + b, 0))

export function reconcile(txns: Txn[], accounts: Account[]): Reconciliation {
  const buckets = BUCKETS.map((b) => {
    const rows = txns.filter((t) => t.flow === b.flow)
    const amounts = b.counts ? rows.map((t) => t.amount) : rows.filter((t) => t.amount > 0).map((t) => t.amount)
    return { ...b, count: rows.length, amount: sum(amounts) }
  })

  const known = new Set<Flow>(BUCKETS.map((b) => b.flow))
  const spend = buckets.find((b) => b.flow === 'spend')?.amount ?? 0
  const refunds = buckets.find((b) => b.flow === 'refund')?.amount ?? 0
  const income = buckets.find((b) => b.flow === 'income')?.amount ?? 0

  const perAccount = accounts.map((a): AccountBalance => {
    const mine = txns.filter((t) => t.accountId === a.id)
    const of = (flow: Flow, direction: 1 | -1): number =>
      sum(mine.filter((t) => t.flow === flow && t.amount * direction > 0).map((t) => Math.abs(t.amount)))

    const charges = sum(
      mine.filter((t) => t.flow === 'spend' || t.flow === 'refund').map((t) => t.amount),
    )
    const paymentsIn = of('card_payment', -1)
    return {
      accountId: a.id,
      label: a.label,
      kind: a.kind,
      charges,
      paymentsIn,
      paymentsOut: of('card_payment', 1),
      transfersIn: of('transfer', -1),
      transfersOut: of('transfer', 1),
      income: sum(mine.filter((t) => t.flow === 'income').map((t) => -t.amount)),
      unsettled: a.kind === 'credit' ? cents(charges - paymentsIn) : null,
    }
  })

  const uncat = txns.filter(
    (t) => (t.flow === 'spend' || t.flow === 'refund') && t.category === 'Uncategorized',
  )
  const unidentified = txns.filter((t) => t.flow === 'income' && !t.salary)

  return {
    buckets,
    accounts: perAccount,
    netSpend: cents(spend + refunds),
    income: cents(-income),
    excludedTotal: sum(
      txns
        .filter((t) => !buckets.find((b) => b.flow === t.flow)?.counts && known.has(t.flow))
        .filter((t) => t.amount > 0)
        .map((t) => t.amount),
    ),
    uncategorized: { count: uncat.length, amount: sum(uncat.map((t) => t.amount)) },
    unidentifiedIncome: {
      count: unidentified.length,
      amount: sum(unidentified.map((t) => -t.amount)),
    },
    lowConfidence: txns.filter((t) => t.confidence === 'low').length,
    txnCount: txns.length,
  }
}
