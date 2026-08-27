import { describe, expect, it } from 'vitest'
import type { Account, Txn } from '../src/types'
import { disambiguate, mergeTxns } from '../src/parsers/dedupe'
import { pairInternalMovement } from '../src/analytics/pairing'
import { analyze } from '../src/analytics/aggregate'
import { txnId } from '../src/lib/hash'

const CHECKING: Account = {
  id: 'boa-deposit', institution: 'Bank of America', kind: 'checking', label: 'BoA Checking',
}
const CARD: Account = {
  id: 'boa-credit', institution: 'Bank of America', kind: 'credit', label: 'BoA Credit Card',
}
const SAVINGS: Account = {
  id: 'boa-savings', institution: 'Bank of America', kind: 'savings', label: 'BoA Savings',
}

const row = (p: Partial<Txn> & { date: string; description: string; amount: number }): Txn => ({
  id: txnId([p.accountId ?? CHECKING.id, p.date, p.description, p.amount.toFixed(2)]),
  merchant: p.description,
  accountId: CHECKING.id,
  category: 'Uncategorized',
  categorySource: 'fallback',
  flow: p.amount > 0 ? 'spend' : 'income',
  sourceFile: 'a.csv',
  confidence: 'high',
  ...p,
})

describe('two real purchases that look identical', () => {
  const twice = [
    row({ date: '2025-12-04', description: 'BLUE BOTTLE COFFEE', amount: 5.75 }),
    row({ date: '2025-12-04', description: 'BLUE BOTTLE COFFEE', amount: 5.75 }),
  ]

  it('both survive the import', () => {
    const merged = mergeTxns([], disambiguate(twice))
    expect(merged.added).toBe(2)
    expect(merged.merged).toHaveLength(2)
    expect(analyze(merged.merged, [CHECKING]).totals.netSpend).toBe(11.5)
  })

  it('re-importing the same file still adds nothing', () => {
    const once = mergeTxns([], disambiguate(twice))
    const again = mergeTxns(once.merged, disambiguate(twice))
    expect(again.added).toBe(0)
    expect(again.merged).toHaveLength(2)
  })
})

describe('the same statement imported as both a PDF and a CSV', () => {
  const fromCsv = [
    row({
      date: '2025-12-04',
      description: "CHECKCARD 1203 TRADER JOE'S #518 BROOKLYN NY",
      merchant: "Trader Joe's",
      amount: 64.12,
      sourceFile: 'boa-checking.csv',
    }),
    row({
      date: '2025-12-09',
      description: 'CHECKCARD 1208 SHELL OIL 57444103 MIAMI FL',
      merchant: 'Shell Oil',
      amount: 48.3,
      sourceFile: 'boa-checking.csv',
    }),
  ]
  const fromPdf = [
    row({
      date: '2025-12-04',
      description: "TRADER JOE'S #518",
      merchant: "Trader Joe's",
      amount: 64.12,
      sourceFile: 'boa-statement.pdf',
      confidence: 'low',
    }),
    row({
      date: '2025-12-09',
      description: 'SHELL OIL 57444103',
      merchant: 'Shell Oil',
      amount: 48.3,
      sourceFile: 'boa-statement.pdf',
      confidence: 'low',
    }),
  ]

  it('does not count every row twice', () => {
    const merged = mergeTxns(disambiguate(fromCsv), disambiguate(fromPdf))
    expect(merged.added).toBe(0)
    expect(merged.duplicates).toBe(2)
    expect(analyze(merged.merged, [CHECKING]).totals.netSpend).toBe(112.42)
  })

  it('keeps the CSV wording when the PDF lands first', () => {
    const merged = mergeTxns(disambiguate(fromPdf), disambiguate(fromCsv))
    expect(merged.merged).toHaveLength(2)
    expect(merged.merged.every((t) => t.confidence === 'high')).toBe(true)
    expect(merged.notes.every((n) => n.kind === 'near')).toBe(true)
  })

  it('leaves two same-priced visits to one merchant a week apart alone', () => {
    const early = disambiguate([
      row({ date: '2025-12-01', description: 'SWEETGREEN', amount: 16.4, sourceFile: 'one.csv' }),
    ])
    const later = disambiguate([
      row({ date: '2025-12-08', description: 'SWEETGREEN', amount: 16.4, sourceFile: 'two.csv' }),
    ])
    expect(mergeTxns(early, later).added).toBe(1)
  })
})

describe('a card payment the descriptor rules do not recognise', () => {
  const ledger = [
    row({
      date: '2025-12-15',
      description: 'ACH DEBIT 8842190 ONLINE PMT REF 8842190',
      amount: 2400,
      accountId: CHECKING.id,
    }),
    row({
      date: '2025-12-16',
      description: 'PAYMENT - THANK YOU',
      amount: -2400,
      accountId: CARD.id,
      category: 'Card Payments',
      categorySource: 'rule',
      flow: 'card_payment',
    }),
    row({ date: '2025-12-02', description: 'RESTAURANT SUPPLY', amount: 2400, accountId: CARD.id, flow: 'spend' }),
    row({
      date: '2025-12-01',
      description: 'SYNECTMEDIA DES:PAYROLL',
      amount: -5000,
      flow: 'income',
      salary: true,
      category: 'Income',
    }),
  ]

  it('counts the payment as spending before pairing, which doubles the month', () => {
    expect(analyze(ledger, [CHECKING, CARD]).totals.netSpend).toBe(4800)
  })

  it('pairs the outbound leg to the card credit and stops counting it', () => {
    const { txns, pairs } = pairInternalMovement(ledger, [CHECKING, CARD])
    expect(pairs).toHaveLength(1)
    expect(pairs[0]!.flow).toBe('card_payment')
    expect(pairs[0]!.anchor).toBe('in')
    expect(analyze(txns, [CHECKING, CARD]).totals.netSpend).toBe(2400)
  })

  it('does not pull in the unrelated purchase of the same amount', () => {
    const { txns } = pairInternalMovement(ledger, [CHECKING, CARD])
    const purchase = txns.find((t) => t.description === 'RESTAURANT SUPPLY')
    expect(purchase?.flow).toBe('spend')
  })

  it('leaves spending at or below salary once the double count is gone', () => {
    const { txns } = pairInternalMovement(ledger, [CHECKING, CARD])
    const { totals } = analyze(txns, [CHECKING, CARD])
    expect(totals.spendRatioSalary).toBeLessThanOrEqual(1)
  })
})

describe('equal and opposite amounts that nothing confirmed', () => {
  const ledger = [
    row({ date: '2025-12-10', description: 'PARTY SUPPLY CO', amount: 300 }),
    row({ date: '2025-12-11', description: 'SOME DEPOSIT', amount: -300, accountId: SAVINGS.id }),
  ]

  it('is reported but never applied', () => {
    const { txns, pairs, suspects } = pairInternalMovement(ledger, [CHECKING, SAVINGS])
    expect(pairs).toHaveLength(0)
    expect(suspects).toHaveLength(1)
    expect(txns.find((t) => t.description === 'PARTY SUPPLY CO')?.flow).toBe('spend')
  })
})

describe('an uncategorised row', () => {
  it('still counts towards the month', () => {
    const ledger = [
      row({ date: '2025-12-03', description: 'ELEVEN FORT MYERS', amount: 41.2 }),
      row({ date: '2025-12-05', description: 'ELEVEN ORLANDO', amount: 33.8 }),
    ]
    const A = analyze(ledger, [CHECKING])
    expect(A.totals.netSpend).toBe(75)
    expect(A.uncategorized.count).toBe(2)
    expect(A.uncategorized.amount).toBe(75)
    expect(A.categories.find((c) => c.category === 'Uncategorized')?.amount).toBe(75)
  })
})

describe('chart axis ticks', () => {
  it('always reach past the tallest point', async () => {
    const { niceTicks } = await import('../src/components/charts')
    for (const peak of [1, 999, 7402, 12000, 12500, 0.5, 1_250_000]) {
      const ticks = niceTicks(peak, 4)
      expect(ticks[0]).toBe(0)
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(peak)
      expect(ticks.length).toBeGreaterThanOrEqual(2)
    }
  })
})
