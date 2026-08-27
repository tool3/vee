import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCSV } from '../src/parsers/table'
import { parseTable } from '../src/parsers/rowParsers'
import { classifyResult, mergeTxns } from '../src/parsers'
import { BUILTIN_RULES } from '../src/categorize/rules'
import { analyze } from '../src/analytics/aggregate'
import { parseAmount, cents } from '../src/lib/money'
import { parseDate, monthRange } from '../src/lib/dates'
import type { ParseResult } from '../src/types'

const fixture = (name: string): string =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8')

const load = (name: string): ParseResult =>
  classifyResult(parseTable(parseCSV(fixture(name), name)), BUILTIN_RULES)

describe('parseAmount', () => {
  it('handles the shapes statements actually use', () => {
    expect(parseAmount('-1,234.56')).toBe(-1234.56)
    expect(parseAmount('$1,234.56')).toBe(1234.56)
    expect(parseAmount('(84.21)')).toBe(-84.21)
    expect(parseAmount('84.21-')).toBe(-84.21)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('n/a')).toBeNull()
    expect(parseAmount(0)).toBe(0)
  })
})

describe('parseDate', () => {
  it('normalises statement date formats', () => {
    expect(parseDate('07/03/2026')).toBe('2026-07-03')
    expect(parseDate('7/3/26')).toBe('2026-07-03')
    expect(parseDate('2026-07-03')).toBe('2026-07-03')
    expect(parseDate('07/03', 2026)).toBe('2026-07-03')
    expect(parseDate('07/03')).toBeNull()
    expect(parseDate('Jul 3, 2026')).toBe('2026-07-03')
  })

  it('reads an Excel serial but refuses a bare amount', () => {
    expect(parseDate(46206)).toBe('2026-07-03')
    expect(parseDate('46206')).toBe('2026-07-03')
    expect(parseDate('1234')).toBeNull()
    expect(parseDate('84')).toBeNull()
  })

  it('spans months inclusively', () => {
    expect(monthRange('2026-06-15', '2026-08-02')).toEqual(['2026-06', '2026-07', '2026-08'])
  })
})

describe('Bank of America checking CSV', () => {
  const r = load('boa-checking.csv')

  it('finds the header under the summary preamble', () => {
    expect(r.format.toLowerCase()).toContain('checking')
    expect(r.txns.length).toBe(15)
  })

  it('flips the sign so positive means money out', () => {
    const rent = r.txns.find((t) => t.description.includes('RENT'))!
    expect(rent.amount).toBe(2450)
    const payroll = r.txns.find((t) => t.description.includes('PAYROLL'))!
    expect(payroll.amount).toBe(-3700)
  })

  it('reconciles against the statement summary', () => {
    const debits = r.reconcile?.find((x) => x.label === 'Total debits')
    expect(debits).toBeDefined()
    expect(debits!.parsed).toBeCloseTo(debits!.stated, 2)
    const credits = r.reconcile?.find((x) => x.label === 'Total credits')
    expect(credits!.parsed).toBeCloseTo(credits!.stated, 2)
  })

  it('classifies payroll as income, not a refund', () => {
    const payroll = r.txns.filter((t) => t.flow === 'income')
    expect(payroll.length).toBe(2)
    expect(payroll.every((t) => t.category === 'Income')).toBe(true)
  })

  it('excludes the savings transfer and both card payments from spend', () => {
    const excluded = r.txns.filter((t) => t.flow === 'transfer' || t.flow === 'card_payment')
    expect(excluded.map((t) => t.flow).sort()).toEqual(['card_payment', 'card_payment', 'transfer'])
  })

  it('reads real merchants out of the card-swipe noise', () => {
    const tj = r.txns.find((t) => t.description.includes('TRADER'))!
    expect(tj.merchant).toMatch(/Trader Joe/i)
    expect(tj.category).toBe('Groceries')
    const payroll = r.txns.find((t) => t.description.includes('PAYROLL'))!
    expect(payroll.merchant).toBe('Synectmedia')
  })
})

describe('Bank of America credit card CSV', () => {
  const r = load('boa-credit.csv')

  it('parses every row and flips the sign', () => {
    expect(r.txns.length).toBe(10)
    const tj = r.txns.find((t) => t.description.includes('TRADER'))!
    expect(tj.amount).toBe(64.12)
  })

  it('treats the payment as a card payment, not shopping', () => {
    const pay = r.txns.find((t) => t.description.includes('PAYMENT'))!
    expect(pay.flow).toBe('card_payment')
    expect(pay.amount).toBe(-742.19)
  })

  it('treats an Amazon credit as a refund on a credit account', () => {
    const refund = r.txns.find((t) => t.amount === -22.1)!
    expect(refund.flow).toBe('refund')
    expect(refund.category).toBe('Shopping')
  })

  it('categorises the gym as a subscription', () => {
    expect(r.txns.find((t) => t.description.includes('EQUINOX'))!.category).toBe('Subscriptions')
  })
})

describe('what an account gets called', () => {
  const parse = (name: string, body: string): ParseResult =>
    classifyResult(parseTable(parseCSV(body, name)), BUILTIN_RULES)

  const CHECKING = [
    'Date,Description,Amount,Running Bal.',
    '08/02/2026,"CHECKCARD 0801 TRADER JOES",-64.12,"3,137.32"',
  ].join('\n')

  it('says only what it knows when the file name gives nothing away', () => {
    // This layout is not unique to one bank, so naming one would be a guess
    // dressed up as a fact.
    expect(parse('statement.csv', CHECKING).accounts[0]!.label).toBe('Checking')
  })

  it('names the bank when the file name does', () => {
    expect(parse('boa-checking-aug.csv', CHECKING).accounts[0]!.label)
      .toBe('Bank of America Checking')
    expect(parse('chase 2026-08.csv', CHECKING).accounts[0]!.label)
      .toBe('Chase Checking')
  })

  it('describes the shape it matched rather than a brand', () => {
    expect(parse('statement.csv', CHECKING).format).toBe('Checking or savings (running balance)')
  })
})

describe('Apple Card CSV', () => {
  const r = load('apple-card.csv')

  it('keeps Apple\'s positive-is-outflow convention', () => {
    expect(r.txns.length).toBe(12)
    expect(r.txns.find((t) => t.merchant.includes('Blue Bottle'))!.amount).toBe(7.25)
  })

  it('uses the issuer category when no rule matches', () => {
    const mta = r.txns.find((t) => t.description.includes('MTA'))!
    expect(mta.category).toBe('Transportation')
  })

  it('detects the payment from the Type column', () => {
    const pay = r.txns.find((t) => t.amount === -512.66)!
    expect(pay.flow).toBe('card_payment')
  })

  it('treats a refund as a refund in the right category', () => {
    const zara = r.txns.find((t) => t.merchant === 'Zara')!
    expect(zara.flow).toBe('refund')
    expect(zara.category).toBe('Shopping')
  })
})

describe('dedupe', () => {
  it('drops an identical re-import instead of doubling the total', () => {
    const first = load('apple-card.csv')
    const again = load('apple-card.csv')
    const m1 = mergeTxns([], first.txns)
    expect(m1.added).toBe(12)
    const m2 = mergeTxns(m1.merged, again.txns)
    expect(m2.added).toBe(0)
    expect(m2.duplicates).toBe(12)
    expect(m2.merged.length).toBe(12)
  })
})

describe('the whole-ledger numbers', () => {
  const checking = load('boa-checking.csv')
  const credit = load('boa-credit.csv')
  const apple = load('apple-card.csv')
  const txns = [...checking.txns, ...credit.txns, ...apple.txns]
  const accounts = [...checking.accounts, ...credit.accounts, ...apple.accounts]
  const A = analyze(txns, accounts)

  it('counts income once', () => {
    expect(A.totals.income).toBe(7400)
  })

  it('never counts a card payment as spend', () => {
    // 742.19 (BoA card) + 512.66 (Apple) appear on BOTH sides: as a debit from
    // checking and as a credit on the card. Neither may reach netSpend.
    expect(A.totals.cardPayments).toBeCloseTo((742.19 + 512.66) * 2, 2)
    // A card payment must never appear as spend. ("RENT PAYMENT" is real
    // spending and must survive - the rule has to be specific, not greedy.)
    const spendDescriptions = txns.filter((t) => t.flow === 'spend').map((t) => t.description)
    expect(spendDescriptions.some((d) => /CREDIT CARD BILL|THANK YOU|APPLE CARD PAYMENT/i.test(d))).toBe(false)
    expect(spendDescriptions.some((d) => /RENT PAYMENT/i.test(d))).toBe(true)
  })

  it('nets refunds out of gross spend', () => {
    expect(A.totals.refunds).toBeCloseTo(22.1 + 45, 2)
    expect(A.totals.netSpend).toBeCloseTo(A.totals.grossSpend - A.totals.refunds, 2)
  })

  it('attributes spend to all three accounts and adds up', () => {
    expect(A.accounts.length).toBe(3)
    const sum = cents(A.accounts.reduce((s, x) => s + x.amount, 0))
    expect(sum).toBeCloseTo(A.totals.netSpend, 2)
    expect(A.accounts.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 5)
  })

  it('splits categories that add back to the total', () => {
    const sum = cents(A.categories.reduce((s, c) => s + c.amount, 0))
    expect(sum).toBeCloseTo(A.totals.netSpend, 2)
  })

  it('gives a ratio consistent with its parts', () => {
    expect(A.totals.spendRatio).toBeCloseTo(A.totals.netSpend / 7400, 6)
    expect(A.totals.savingsRate!).toBeCloseTo(1 - A.totals.netSpend / 7400, 6)
    expect(A.totals.net).toBeCloseTo(7400 - A.totals.netSpend, 2)
  })

  it('categorises every row in the fixtures', () => {
    // The fixtures use real BoA/Apple descriptors, abbreviations included
    // (WHOLEFDS, CHECKCARD prefixes, AMZN MKTP). Nothing should fall through.
    expect(A.uncategorized.count).toBe(0)
  })

  it('reports the real date span', () => {
    // 07/01 is the "Beginning balance" carry row and is correctly skipped.
    expect(A.dateRange).toEqual({ from: '2026-07-02', to: '2026-07-30' })
  })
})

/* ==========================================================================
 * Employer-based salary detection, and the month-level view across a mix of
 * sources including a card from an institution with no dedicated parser.
 * ========================================================================== */

import type { Rule } from '../src/types'

const employerRule = (name: string): Rule => ({
  id: 'employer-0',
  pattern: name,
  category: 'Income',
  flow: 'income',
  tag: 'salary',
  enabled: true,
  builtin: false,
  employer: true,
})

const loadWith = (name: string, rules: Rule[]): ParseResult =>
  classifyResult(parseTable(parseCSV(fixture(name), name)), rules)

describe('external credit card with named columns (Chase)', () => {
  const r = load('chase-credit-2026-08.csv')

  it('recognises the institution from the export', () => {
    expect(r.format).toContain('Chase')
    expect(r.accounts[0]!.institution).toBe('Chase')
  })

  it('infers a credit card, not a checking account', () => {
    // A "Payment Thank You" row only exists on a card statement. Getting this
    // wrong would make every refund look like income.
    expect(r.accounts[0]!.kind).toBe('credit')
  })

  it('flips the sign so purchases are money out', () => {
    const lucali = r.txns.find((t) => t.description.includes('LUCALI'))!
    expect(lucali.amount).toBe(92.5)
    expect(lucali.flow).toBe('spend')
  })

  it('excludes its payment from spend', () => {
    const pay = r.txns.find((t) => t.amount < 0)!
    expect(pay.flow).toBe('card_payment')
  })

  it('uses the issuer category where our rules are silent', () => {
    expect(r.txns.find((t) => t.description.includes('TICKETMASTER'))!.category)
      .toBe('Entertainment')
    expect(r.txns.find((t) => t.description.includes('MARRIOTT'))!.category).toBe('Travel')
  })

  it('keys both monthly exports to the SAME account', () => {
    // chase-credit-2026-07 and -08 must not become two separate sources.
    const jul = load('chase-credit-2026-07.csv')
    expect(jul.accounts[0]!.id).toBe(r.accounts[0]!.id)
  })
})

describe('naming an employer identifies salary', () => {
  const rules = [employerRule('SYNECTMEDIA'), ...BUILTIN_RULES]
  const jul = loadWith('boa-checking.csv', rules)
  const aug = loadWith('boa-checking-aug.csv', rules)
  const A = analyze([...jul.txns, ...aug.txns], jul.accounts)

  it('tags only the employer deposits as salary', () => {
    const salaried = [...jul.txns, ...aug.txns].filter((t) => t.salary)
    expect(salaried.length).toBe(4)
    expect(salaried.every((t) => t.flow === 'income')).toBe(true)
    expect(salaried.every((t) => /SYNECTMEDIA/.test(t.description))).toBe(true)
  })

  it('separates salary from other income', () => {
    // 4 × 3,700 pay, plus $1.84 of interest that is income but not salary.
    expect(A.totals.salary).toBeCloseTo(14800, 2)
    expect(A.totals.otherIncome).toBeCloseTo(1.84, 2)
    expect(A.totals.income).toBeCloseTo(14801.84, 2)
  })

  it('derives a monthly salary and a pay cadence', () => {
    expect(A.salaryProfile.monthlyMedian).toBeCloseTo(7400, 2)
    expect(A.salaryProfile.perDeposit).toBeCloseTo(3700, 2)
    expect(A.salaryProfile.cadence).toBe('semi-monthly')
    expect(A.salaryProfile.deposits).toBe(4)
    expect(A.salaryProfile.employers).toEqual(['Synectmedia'])
  })

  it('offers a ratio against salary distinct from one against all income', () => {
    expect(A.totals.spendRatioSalary).toBeCloseTo(A.totals.netSpend / 14800, 6)
    expect(A.totals.spendRatio).toBeCloseTo(A.totals.netSpend / 14801.84, 6)
    expect(A.totals.spendRatioSalary!).toBeGreaterThan(A.totals.spendRatio!)
  })

  it('does not turn a PAYMENT TO a like-named merchant into income', () => {
    // The guard that matters: an employer rule forcing flow "income" must not
    // fire on an outflow just because the name matched.
    const paidOut = classifyResult(
      parseTable(parseCSV(
        'Date,Description,Amount,Running Bal.\n08/03/2026,"SYNECTMEDIA INVOICE",-500.00,"1.00"\n',
        'x.csv',
      )),
      [employerRule('SYNECTMEDIA'), ...BUILTIN_RULES],
    )
    const row = paidOut.txns[0]!
    expect(row.amount).toBe(500)
    expect(row.flow).toBe('spend')
    expect(row.salary).toBeFalsy()
  })
})

describe('month-level analysis across four sources', () => {
  const rules = [employerRule('SYNECTMEDIA'), ...BUILTIN_RULES]
  const files = [
    'boa-checking.csv', 'boa-credit.csv', 'apple-card.csv', 'chase-credit-2026-07.csv',
    'boa-checking-aug.csv', 'boa-credit-aug.csv', 'apple-card-aug.csv', 'chase-credit-2026-08.csv',
  ]
  const results = files.map((f) => loadWith(f, rules))
  const txns = results.flatMap((r) => r.txns)
  const accounts = [...new Map(results.flatMap((r) => r.accounts).map((a) => [a.id, a])).values()]
  const A = analyze(txns, accounts)

  it('resolves exactly four accounts', () => {
    expect(accounts.map((a) => a.id).sort()).toEqual(
      ['apple-card', 'boa-credit', 'boa-deposit', 'ext-chase-credit'],
    )
  })

  it('splits into two months', () => {
    expect(A.months.map((m) => m.key)).toEqual(['2026-07', '2026-08'])
  })

  it('gives each month its own ratio and per-account split', () => {
    for (const m of A.months) {
      expect(m.ratio).not.toBeNull()
      // Every account's contribution must sum back to that month's spend.
      const sum = cents(Object.values(m.byAccount).reduce((s, v) => s + v, 0))
      expect(sum).toBeCloseTo(m.spend, 2)
      // All four sources should appear in a full month.
      expect(Object.keys(m.byAccount).length).toBe(4)
    }
  })

  it('reconciles the months back to the overall totals', () => {
    expect(cents(A.months.reduce((s, m) => s + m.spend, 0))).toBeCloseTo(A.totals.netSpend, 2)
    expect(cents(A.months.reduce((s, m) => s + m.income, 0))).toBeCloseTo(A.totals.income, 2)
    expect(cents(A.months.reduce((s, m) => s + m.salary, 0))).toBeCloseTo(A.totals.salary, 2)
  })

  it('flags the clipped edge months rather than reading them as cheap', () => {
    // July data starts on the 2nd and August ends on the 29th, so both edges
    // are partial - the flag is what stops a half month reading as a saving.
    expect(A.months.every((m) => m.partial)).toBe(true)
  })

  it('never double counts a card payment, across four accounts', () => {
    const spend = txns.filter((t) => t.flow === 'spend')
    expect(spend.some((t) => /THANK YOU|CREDIT CARD BILL|CARD PAYMENT|CRD EPAY/i.test(t.description)))
      .toBe(false)
    // Every payment leaving checking has a matching credit on a card, so the
    // excluded total is roughly double the sum of the payments themselves.
    expect(A.totals.cardPayments).toBeGreaterThan(0)
  })

  it('scopes cleanly to a single month, the way the UI filters', () => {
    const august = txns.filter((t) => t.date >= '2026-08-01' && t.date <= '2026-08-31')
    const M = analyze(august, accounts)
    expect(M.totals.salary).toBeCloseTo(7400, 2)
    expect(M.salaryProfile.deposits).toBe(2)
    expect(M.accounts.length).toBe(4)
    expect(cents(M.categories.reduce((s, c) => s + c.amount, 0))).toBeCloseTo(M.totals.netSpend, 2)
    const augMonth = A.months.find((m) => m.key === '2026-08')!
    expect(M.totals.netSpend).toBeCloseTo(augMonth.spend, 2)
  })
})

describe('the "moved, not spent" figure', () => {
  const rules = [employerRule('SYNECTMEDIA'), ...BUILTIN_RULES]
  const checking = loadWith('boa-checking.csv', rules)
  const boaCard = loadWith('boa-credit.csv', rules)
  const apple = loadWith('apple-card.csv', rules)
  const A = analyze(
    [...checking.txns, ...boaCard.txns, ...apple.txns],
    [...checking.accounts, ...boaCard.accounts, ...apple.accounts],
  )

  it('reports one leg of each card payment, not two', () => {
    // 742.19 + 512.66 left checking; the same amounts also land as credits on
    // the two cards. The headline figure must be the money that moved once.
    expect(A.totals.cardPaymentsOut).toBeCloseTo(742.19 + 512.66, 2)
    expect(A.totals.cardPayments).toBeCloseTo((742.19 + 512.66) * 2, 2)
    expect(A.totals.transfersOut).toBeCloseTo(1000, 2)
  })
})
