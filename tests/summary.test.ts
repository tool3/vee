import { describe, expect, it } from 'vitest'
import type { Txn } from '../src/types'
import { summarize } from '../src/analytics/summary'
import { findRecurring } from '../src/analytics/recurring'
import { txnId } from '../src/lib/hash'

const row = (p: Partial<Txn> & { date: string; description: string; amount: number }): Txn => ({
  id: txnId([p.date, p.description, p.amount.toFixed(2), String(Math.random())]),
  merchant: p.description,
  accountId: 'checking',
  category: 'Shopping',
  categorySource: 'rule',
  flow: p.amount > 0 ? 'spend' : 'income',
  sourceFile: 'a.csv',
  confidence: 'high',
  ...p,
})

const monthly = (merchant: string, amount: number, dayOfMonth: number, months: string[]): Txn[] =>
  months.map((m) =>
    row({
      date: `${m}-${String(dayOfMonth).padStart(2, '0')}`,
      description: merchant,
      amount,
      category: 'Subscriptions',
    }),
  )

describe('the month summary', () => {
  const ledger = [
    row({ date: '2026-03-01', description: 'PAYROLL', amount: -6000, flow: 'income', salary: true, category: 'Income' }),
    row({ date: '2026-03-03', description: 'RENT', amount: 2200, category: 'Housing' }),
    row({ date: '2026-03-05', description: 'WHOLE FOODS', amount: 180, category: 'Groceries' }),
    row({ date: '2026-03-14', description: 'SOME RESTAURANT', amount: 90, category: 'Dining' }),
    row({ date: '2026-03-14', description: 'A SHOP', amount: 130, category: 'Shopping' }),
  ]

  const S = summarize(ledger, '2026-03')

  it('reports what came in, what went out and what stayed', () => {
    expect(S.income).toBe(6000)
    expect(S.spend).toBe(2600)
    expect(S.kept).toBe(3400)
    expect(S.ratio).toBeCloseTo(2600 / 6000)
  })

  it('separates what was decided for you from what you chose', () => {
    expect(S.essentials).toBe(2380)
    expect(S.lifestyle).toBe(220)
    expect(S.essentialShare).toBeCloseTo(2380 / 2600)
  })

  it('lays the month out as whole calendar weeks', () => {
    expect(S.days.length % 7).toBe(0)
    expect(S.days[0]!.weekday).toBe(0)
    expect(S.days.filter((d) => !d.outside)).toHaveLength(31)
  })

  it('finds the day the money actually went', () => {
    expect(S.busiestDay?.date).toBe('2026-03-03')
    expect(S.busiestDay?.amount).toBe(2200)
  })

  it('names the single largest purchase', () => {
    expect(S.biggest?.description).toBe('RENT')
  })

  it('averages only over days something happened', () => {
    // Four purchases, but two of them landed on the same day.
    expect(S.dailyAverage).toBeCloseTo(2600 / 3, 2)
  })

  it('ranks what changed against the month before', () => {
    const prev = [row({ date: '2026-02-10', description: 'SOME RESTAURANT', amount: 400, category: 'Dining' })]
    const withPrev = summarize(ledger, '2026-03', prev)
    expect(withPrev.movers[0]).toMatchObject({ label: 'Housing', delta: 2200 })
    expect(withPrev.movers.find((m) => m.label === 'Dining')?.delta).toBe(-310)
  })
})

describe('the runway through the month', () => {
  it('follows what is left day by day, and never runs out when pay covers it', () => {
    const S = summarize([
      row({ date: '2026-03-01', description: 'PAYROLL', amount: -3000, flow: 'income', category: 'Income' }),
      row({ date: '2026-03-10', description: 'RENT', amount: 1000, category: 'Housing' }),
    ], '2026-03')
    expect(S.runway).toHaveLength(31)
    expect(S.runway[0]!.left).toBe(3000)
    expect(S.runway[8]!.left).toBe(3000)
    expect(S.runway[9]!.left).toBe(2000)
    expect(S.runway[30]!.left).toBe(2000)
    expect(S.ranOutOn).toBeNull()
  })

  it('names the day the money ran out', () => {
    const S = summarize([
      row({ date: '2026-03-01', description: 'PAYROLL', amount: -1000, flow: 'income', category: 'Income' }),
      row({ date: '2026-03-05', description: 'RENT', amount: 600, category: 'Housing' }),
      row({ date: '2026-03-12', description: 'A BIG THING', amount: 700, category: 'Shopping' }),
    ], '2026-03')
    expect(S.ranOutOn).toBe('2026-03-12')
    expect(S.runway[11]!.left).toBe(-300)
  })

  it('does not call the first of the month a run-out when pay lands later', () => {
    const S = summarize([
      row({ date: '2026-03-02', description: 'A THING', amount: 50, category: 'Shopping' }),
      row({ date: '2026-03-03', description: 'PAYROLL', amount: -4000, flow: 'income', category: 'Income' }),
      row({ date: '2026-03-20', description: 'ANOTHER THING', amount: 100, category: 'Shopping' }),
    ], '2026-03')
    expect(S.runway[1]!.left).toBe(-50)
    expect(S.ranOutOn).toBeNull()
  })

  it('ignores transfers and card payments, which move money without spending it', () => {
    const S = summarize([
      row({ date: '2026-03-01', description: 'PAYROLL', amount: -2000, flow: 'income', category: 'Income' }),
      row({ date: '2026-03-04', description: 'TO SAVINGS', amount: 1500, flow: 'transfer', category: 'Transfers' }),
      row({ date: '2026-03-05', description: 'CARD BILL', amount: 900, flow: 'card_payment', category: 'Card Payments' }),
    ], '2026-03')
    expect(S.runway[30]!.left).toBe(2000)
    expect(S.ranOutOn).toBeNull()
  })
})

describe('recurring charges', () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04']

  it('finds a subscription and states the yearly cost', () => {
    const found = findRecurring(monthly('NETFLIX.COM', 15.49, 12, months))
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ cadence: 'monthly', charges: 4, typical: 15.49, perYear: 185.88 })
  })

  it('tolerates a bill that drifts a few days and a few cents', () => {
    const found = findRecurring([
      row({ date: '2026-01-03', description: 'CON EDISON', amount: 118.42, category: 'Utilities' }),
      row({ date: '2026-02-05', description: 'CON EDISON', amount: 124.1, category: 'Utilities' }),
      row({ date: '2026-03-02', description: 'CON EDISON', amount: 121.77, category: 'Utilities' }),
    ])
    expect(found).toHaveLength(1)
    expect(found[0]!.variable).toBe(true)
  })

  it('does not call a fortnightly grocery run a subscription', () => {
    expect(findRecurring([
      row({ date: '2026-01-04', description: 'WHOLE FOODS', amount: 104.2, category: 'Groceries' }),
      row({ date: '2026-01-18', description: 'WHOLE FOODS', amount: 121.9, category: 'Groceries' }),
      row({ date: '2026-02-01', description: 'WHOLE FOODS', amount: 96.4, category: 'Groceries' }),
      row({ date: '2026-02-15', description: 'WHOLE FOODS', amount: 130.05, category: 'Groceries' }),
    ])).toHaveLength(0)
  })

  it('does admit a habit-shaped category when the charge is identical', () => {
    const found = findRecurring([
      row({ date: '2026-01-06', description: 'MEAL KIT CO', amount: 79.99, category: 'Groceries' }),
      row({ date: '2026-02-06', description: 'MEAL KIT CO', amount: 79.99, category: 'Groceries' }),
      row({ date: '2026-03-06', description: 'MEAL KIT CO', amount: 79.99, category: 'Groceries' }),
    ])
    expect(found).toHaveLength(1)
    expect(found[0]!.basis).toBe('observed')
  })

  it('finds a subscription from only two statements', () => {
    const found = findRecurring([
      row({ date: '2026-01-12', description: 'SPOTIFY USA', amount: 11.99, category: 'Subscriptions' }),
      row({ date: '2026-02-12', description: 'SPOTIFY USA', amount: 11.99, category: 'Subscriptions' }),
    ])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ basis: 'observed', cadence: 'monthly', perYear: 143.88 })
  })

  it('flags a single subscription charge as a guess, not a measurement', () => {
    const found = findRecurring([
      row({ date: '2026-02-09', description: 'NETFLIX.COM', amount: 15.49, category: 'Subscriptions' }),
    ])
    expect(found).toHaveLength(1)
    expect(found[0]!.basis).toBe('likely')
  })

  it('does not guess from a single charge outside a committed category', () => {
    expect(findRecurring([
      row({ date: '2026-02-09', description: 'SOME SHOP', amount: 40, category: 'Shopping' }),
    ])).toHaveLength(0)
  })

  it('counts rent and the bills from a single statement', () => {
    const found = findRecurring([
      row({ date: '2026-08-06', description: 'RENT PAYMENT 220 W 15TH LLC', amount: 2450, category: 'Housing' }),
      row({ date: '2026-08-08', description: 'CON EDISON ONLINE', amount: 131, category: 'Utilities' }),
      row({ date: '2026-08-20', description: 'GEICO *AUTO', amount: 142, category: 'Insurance' }),
    ])
    expect(found.map((r) => r.merchant).sort()).toHaveLength(3)
    expect(found.every((r) => r.basis === 'likely')).toBe(true)
    expect(found.reduce((sum, r) => sum + r.perMonth, 0)).toBe(2723)
  })

  it('does not read a hardware run as a housing commitment', () => {
    expect(findRecurring([
      row({ date: '2026-08-11', description: 'HOME DEPOT #1234', amount: 332, category: 'Housing' }),
    ])).toHaveLength(0)
  })

  it('ignores a merchant visited at no particular rhythm', () => {
    expect(findRecurring([
      row({ date: '2026-01-04', description: 'CORNER DELI', amount: 12 }),
      row({ date: '2026-01-06', description: 'CORNER DELI', amount: 12 }),
      row({ date: '2026-03-19', description: 'CORNER DELI', amount: 12 }),
    ])).toHaveLength(0)
  })

  it('ignores a merchant whose amount swings wildly', () => {
    expect(findRecurring([
      row({ date: '2026-01-10', description: 'BIG BOX', amount: 20 }),
      row({ date: '2026-02-10', description: 'BIG BOX', amount: 220 }),
      row({ date: '2026-03-10', description: 'BIG BOX', amount: 15 }),
    ])).toHaveLength(0)
  })

  it('normalises a yearly charge onto a monthly footing', () => {
    const found = findRecurring([
      row({ date: '2024-05-02', description: 'AMAZON PRIME', amount: 139, category: 'Subscriptions' }),
      row({ date: '2025-05-04', description: 'AMAZON PRIME', amount: 139, category: 'Subscriptions' }),
      row({ date: '2026-05-01', description: 'AMAZON PRIME', amount: 139, category: 'Subscriptions' }),
    ])
    expect(found[0]).toMatchObject({ cadence: 'yearly', perYear: 139 })
    expect(found[0]!.perMonth).toBeCloseTo(11.58, 1)
  })
})
