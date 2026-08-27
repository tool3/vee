import { describe, expect, it } from 'vitest'
import type { Account } from '../src/types'
import { classify, compileRules } from '../src/categorize/engine'
import { BUILTIN_RULES } from '../src/categorize/rules'
import { cleanMerchant } from '../src/parsers/text'

const CHECKING: Account = {
  id: 'boa-deposit', institution: 'Bank of America', kind: 'checking', label: 'BoA Checking',
}
const CARD: Account = {
  id: 'card', institution: 'Chase', kind: 'credit', label: 'Chase Card',
}

const rules = compileRules(BUILTIN_RULES)

const categoryOf = (description: string, account = CHECKING, issuerCategory?: string): string =>
  classify(
    {
      description,
      merchant: cleanMerchant(description),
      amount: 25,
      ...(issuerCategory ? { issuerCategory } : {}),
    },
    account,
    rules,
  ).category

describe('descriptor cleaning', () => {
  it('strips the processor marker so the brand is what is left', () => {
    expect(cleanMerchant('SQ *JOE COFFEE BROOKLYN NY')).toBe('Joe Coffee Brooklyn')
    expect(cleanMerchant('TST* SWEETGREEN 1234')).toBe('Sweetgreen')
    expect(cleanMerchant('STRIPE:LUCALI PIZZA')).toBe('Lucali Pizza')
    expect(cleanMerchant('CHECKCARD 0802 TRADER JOES #512 NEW YORK NY')).toMatch(/^Trader Joes/)
  })

  it('drops a trailing state and ZIP, and a trailing date', () => {
    expect(cleanMerchant('SHELL OIL AUSTIN TX 78704')).toBe('Shell Oil Austin')
    expect(cleanMerchant('EXXONMOBIL 09/14')).toBe('Exxonmobil')
  })
})

describe('a statement full of ordinary merchants', () => {
  const cases: [string, string][] = [
    ['CHECKCARD 0812 TRADER JOES #512 NEW YORK NY', 'Groceries'],
    ['SQ *BLUE BOTTLE COFFEE', 'Dining'],
    ['TST* SHAKE SHACK 0142', 'Dining'],
    ['DOORDASH*ORDER', 'Dining'],
    ['CHIPOTLE 2417', 'Dining'],
    ['UBER TRIP HELP.UBER.COM CA', 'Transportation'],
    ['LYFT *RIDE THU 2PM', 'Transportation'],
    ['SHELL OIL 57444103', 'Auto & Gas'],
    ['EXXONMOBIL 4477', 'Auto & Gas'],
    ['SPOTHERO PARKING', 'Auto & Gas'],
    ['CON EDISON ONLINE NEW YORK NY', 'Utilities'],
    ['T-MOBILE POSTPAID', 'Utilities'],
    ['SPECTRUM 800-892-4357', 'Utilities'],
    ['GEICO *AUTO', 'Insurance'],
    ['CVS/PHARMACY #0234', 'Health'],
    ['ONE MEDICAL MEMBERSHIP', 'Health'],
    ['NETFLIX.COM', 'Subscriptions'],
    ['SPOTIFY USA', 'Subscriptions'],
    ['EQUINOX FITNESS', 'Subscriptions'],
    ['ANYTIME FITNESS', 'Subscriptions'],
    ['AMZN MKTP US*RT4G82L02', 'Shopping'],
    ['TARGET 00023456', 'Shopping'],
    ['DSW SHOE WAREHOUSE', 'Shopping'],
    ['CHEWY.COM', 'Shopping'],
    ['DELTA AIR LINES ATLANTA GA', 'Travel'],
    ['MARRIOTT BONVOY', 'Travel'],
    ['HAMPTON INN DOWNTOWN', 'Travel'],
    ['AMC THEATRES 6', 'Entertainment'],
    ['TOPGOLF AUSTIN', 'Entertainment'],
    ['GREAT CLIPS #4021', 'Personal Care'],
    ['MASSAGE ENVY SPA', 'Personal Care'],
    ['HOME DEPOT #1234', 'Housing'],
    ['PUBLIC STORAGE 2288', 'Housing'],
    ['ATM WITHDRAWAL 08/22', 'Cash & ATM'],
  ]

  it.each(cases)('%s is %s', (descriptor, expected) => {
    expect(categoryOf(descriptor)).toBe(expected)
  })

  it('places the great majority of a typical statement', () => {
    const placed = cases.filter(([d]) => categoryOf(d) !== 'Uncategorized')
    expect(placed.length / cases.length).toBeGreaterThan(0.95)
  })
})

describe('what the dictionary must not swallow', () => {
  it('does not read a card issuer name as a clothing shop', () => {
    expect(categoryOf('AMERICAN EXPRESS ACH PMT', CARD)).toBe('Card Payments')
  })

  it('keeps a payment to a card out of every spending bucket', () => {
    expect(categoryOf('CHASE CREDIT CRD DES:EPAY')).toBe('Card Payments')
    expect(categoryOf('PAYMENT - THANK YOU', CARD)).toBe('Card Payments')
  })

  it('does not turn a transfer into a purchase', () => {
    expect(categoryOf('ONLINE BANKING TRANSFER TO SAV 4455')).toBe('Transfers')
  })

  it('does not read a rental car as housing', () => {
    expect(categoryOf('ENTERPRISE RENT-A-CAR 4471')).toBe('Travel')
  })

  it('does not read a place name containing PARK as parking', () => {
    expect(categoryOf('MENLO PARK DENTAL GROUP')).toBe('Health')
  })
})

describe('the issuer own category', () => {
  it('is used when no rule or brand matches', () => {
    expect(categoryOf('SOME LOCAL PLACE LLC', CARD, 'Coffee Shops')).toBe('Dining')
    expect(categoryOf('ANOTHER PLACE', CARD, 'Home Improvement')).toBe('Housing')
    expect(categoryOf('A THIRD PLACE', CARD, 'Public Transportation')).toBe('Transportation')
  })

  it('never beats a brand we actually recognise', () => {
    expect(categoryOf('NETFLIX.COM', CARD, 'Merchandise')).toBe('Subscriptions')
  })
})
