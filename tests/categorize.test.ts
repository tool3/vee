import { describe, expect, it } from 'vitest'
import { lookupOffline, LEXICON_SIZE } from '../src/categorize/lexicon'
import {
  assertSafeQuery, categoryFromDescription, lookupMerchant, scrubForLookup,
} from '../src/categorize/online'
import { merchantKey } from '../src/categorize/engine'

describe('the offline brand dictionary', () => {
  it('is substantial enough to make the online lookup a last resort', () => {
    expect(LEXICON_SIZE).toBeGreaterThan(500)
  })

  it.each([
    ['WHOLEFDS UNS#1043 NEW YORK', 'Groceries'],
    ['TRADER JOES #512', 'Groceries'],
    ['SQ *JOE COFFEE 14', 'Dining'],
    ['DOORDASH*CHIPOTLE', 'Dining'],
    ['UBER TRIP HELP.UBER.COM', 'Transportation'],
    ['SHELL OIL 57444444', 'Auto & Gas'],
    ['CON EDISON ONLINE PAYMENT', 'Utilities'],
    ['NETFLIX.COM', 'Subscriptions'],
    ['EQUINOX FITNESS', 'Subscriptions'],
    ['AMZN MKTP US*RT4G82L01', 'Shopping'],
    ['DELTA AIR LINES', 'Travel'],
    ['MARRIOTT BONVOY', 'Travel'],
    ['SEPHORA #1120', 'Personal Care'],
    ['DUANE READE 14022', 'Health'],
    ['TICKETMASTER', 'Entertainment'],
    ['GEICO *AUTO', 'Insurance'],
    ['HOME DEPOT #1234', 'Housing'],
  ])('places %s as %s', (desc, expected) => {
    expect(lookupOffline('', desc)?.category).toBe(expected)
  })

  it('prefers the longer brand when two could match', () => {
    // "apple store" must beat "apple", "whole foods market" must beat "market".
    expect(lookupOffline('', 'APPLE STORE #R123')?.category).toBe('Shopping')
    expect(lookupOffline('', 'WHOLE FOODS MARKET')?.category).toBe('Groceries')
  })

  it('reads the business type out of an unknown local name', () => {
    const hits = [
      ['LUCALI PIZZERIA', 'Dining'],
      ['PARK SLOPE DENTAL ARTS', 'Health'],
      ['CARROLL GARDENS BARBER SHOP', 'Personal Care'],
      ['HUDSON VALLEY BREWING CO', 'Dining'],
      ['ATLANTIC AVE ANIMAL CLINIC', 'Health'],
      ['GOWANUS SELF STORAGE', 'Housing'],
    ] as const
    for (const [name, category] of hits) {
      const hit = lookupOffline('', name)
      expect(hit?.category, name).toBe(category)
      expect(hit?.via, name).toBe('shape')
    }
  })

  it('says nothing rather than guessing on a truly opaque name', () => {
    expect(lookupOffline('', 'KRT VENTURES LLC')).toBeNull()
    expect(lookupOffline('', 'PMT 88213')).toBeNull()
  })
})

describe('what the online lookup is allowed to send', () => {
  it('strips every digit, so no card, store or reference number can leak', () => {
    expect(scrubForLookup('CHECKCARD 0802 TRADER JOES #512 NEW YORK NY')).not.toMatch(/\d/)
    expect(scrubForLookup('SQ *LUCALI 4477119')).not.toMatch(/\d/)
    expect(scrubForLookup('AMZN MKTP US*RT4G82L01')).not.toMatch(/\d/)
  })

  it('reduces a descriptor to a plain merchant name', () => {
    expect(scrubForLookup('CHECKCARD 0802 TRADER JOES #512 NEW YORK NY')).toBe('trader joes new york')
    expect(scrubForLookup('TST* LUCALI')).toBe('lucali')
    expect(scrubForLookup('SEPHORA #1120')).toBe('sephora')
  })

  it('never sends more than four words', () => {
    const long = scrubForLookup('SOME VERY LONG MERCHANT NAME WITH MANY WORDS INDEED')
    expect(long.split(' ').length).toBeLessThanOrEqual(4)
  })

  it('refuses anything that still looks like an identifier', () => {
    expect(assertSafeQuery('trader joes')).toBe(true)
    expect(assertSafeQuery('lucali')).toBe(true)
    expect(assertSafeQuery('acct 12345')).toBe(false)     // digits
    expect(assertSafeQuery('tal@example.com')).toBe(false) // an address
    expect(assertSafeQuery('a')).toBe(false)               // too short
    expect(assertSafeQuery('x'.repeat(80))).toBe(false)    // too long
  })

  it('groups rows onto one lookup key, so a name is only ever sent once', () => {
    const a = merchantKey('Trader Joes #512', 'CHECKCARD 0802 TRADER JOES #512')
    const b = merchantKey('Trader Joes #877', 'CHECKCARD 0915 TRADER JOES #877')
    expect(a).toBe(b)
  })
})

describe('reading a category out of an encyclopedia description', () => {
  it.each([
    ['American chain of coffeehouses and roastery reserves', 'Dining'],
    ['Italian restaurant in Brooklyn, New York', 'Dining'],
    ['American multinational supermarket chain', 'Groceries'],
    ['major airline of the United States', 'Travel'],
    ['American multinational hotel and hospitality company', 'Travel'],
    ['American pharmacy chain', 'Health'],
    ['American automobile insurance company', 'Insurance'],
    ['streaming service and production company', 'Subscriptions'],
    ['American multinational e-commerce company', 'Shopping'],
    ['public transit authority serving New York City', 'Transportation'],
    ['American electric utility company', 'Utilities'],
  ])('maps %s', (description, expected) => {
    expect(categoryFromDescription(description)).toBe(expected)
  })

  it('returns nothing for a description that says nothing useful', () => {
    expect(categoryFromDescription('village in northern Italy')).toBeNull()
    expect(categoryFromDescription('')).toBeNull()
  })
})

/* The network is stubbed: these assert OUR request shape and parsing, not
 * Wikidata's uptime. The stub also records exactly what was requested, which
 * is how we prove no identifier is ever put on the wire. */
describe('the lookup request itself', () => {
  const seen: string[] = []
  const server = {
    async listen() {
      const { createServer } = await import('node:http')
      return new Promise<{ base: string; close: () => void }>((resolve) => {
        const s = createServer((req, res) => {
          seen.push(req.url ?? '')
          const url = new URL(req.url ?? '', 'http://x')
          const search = url.searchParams.get('search') ?? url.searchParams.get('srsearch') ?? ''
          res.setHeader('Content-Type', 'application/json')
          if (url.searchParams.get('action') === 'wbsearchentities') {
            res.end(JSON.stringify(
              search.includes('lucali')
                ? { search: [{ label: 'Lucali', description: 'Italian restaurant in Brooklyn' }] }
                : search.includes('nothingness')
                  ? { search: [{ label: 'Nothingness', description: 'philosophical concept' }] }
                  : { search: [] },
            ))
          } else {
            res.end(JSON.stringify({ query: { search: [] } }))
          }
        })
        s.listen(0, () => {
          const addr = s.address()
          const port = typeof addr === 'object' && addr ? addr.port : 0
          resolve({ base: `http://127.0.0.1:${port}`, close: () => s.close() })
        })
      })
    },
  }

  it('sends only the scrubbed name, and parses the answer', async () => {
    const { base, close } = await server.listen()
    try {
      const out = await lookupMerchant('TST* LUCALI 4477119', { base, timeoutMs: 4000 })
      expect(out.category).toBe('Dining')
      expect(out.source).toBe('wikidata')
      expect(out.query).toBe('lucali')

      // What actually went on the wire.
      const wire = seen.join(' ')
      expect(wire).toContain('lucali')
      expect(wire).not.toContain('4477119')
      expect(wire).not.toContain('TST')
      expect(/search=[^&]*\d/.test(wire)).toBe(false)
    } finally { close() }
  })

  it('reports no match rather than forcing a category', async () => {
    const { base, close } = await server.listen()
    try {
      const out = await lookupMerchant('NOTHINGNESS', { base, timeoutMs: 4000 })
      expect(out.category).toBeNull()
      expect(out.source).toBe('none')
    } finally { close() }
  })

  it('makes no request at all for an unsafe name', async () => {
    const before = seen.length
    const out = await lookupMerchant('88213', { base: 'http://127.0.0.1:1', timeoutMs: 500 })
    expect(out.category).toBeNull()
    expect(out.evidence).toMatch(/skipped/)
    expect(seen.length).toBe(before)
  })

  it('gives up rather than hanging when the endpoint is unreachable', async () => {
    const out = await lookupMerchant('sweetgreen', { base: 'http://127.0.0.1:1', timeoutMs: 800 })
    expect(out.category).toBeNull()
    expect(out.source).toBe('none')
  })
})

describe('stems match their own inflections', () => {
  /**
   * Regression guard for a bug hit three times in this codebase: writing
   * /\bpharmac\b/ and expecting it to match "pharmacy". A truncated stem needs
   * an explicit tail, or it only matches a word that does not exist.
   */
  it.each([
    'pharmacy', 'pharmacies', 'dermatology', 'dermatologist', 'orthodontics',
    'therapy', 'therapist', 'psychology', 'psychologist', 'radiology',
  ])('recognises %s as health', (word) => {
    expect(lookupOffline('', `PARK SLOPE ${word.toUpperCase()}`)?.category).toBe('Health')
  })

  it.each([
    ['American chain of coffeehouses', 'Dining'],
    ['a coffeehouse in Seattle', 'Dining'],
    ['American pharmacy chain', 'Health'],
    ['chain of pharmacies', 'Health'],
    ['American insurance company', 'Insurance'],
    ['multinational insurer', 'Insurance'],
    ['grocery retailer', 'Groceries'],
    ['American supermarket chain', 'Groceries'],
    ['craft brewery in Vermont', 'Dining'],
    ['low-cost airline based in Ireland', 'Travel'],
    ['chain of hotels', 'Travel'],
    ['clinical laboratory company', 'Health'],
  ])('maps the description %s', (text, expected) => {
    expect(categoryFromDescription(text)).toBe(expected)
  })
})

describe('merchant names a person would recognise', () => {
  it('folds a bank\'s spelling variants onto one name', async () => {
    const { canonicalMerchant } = await import('../src/categorize/lexicon')
    // All three appear in the fixtures as separate descriptors.
    expect(canonicalMerchant('Delta Air Lines Atlanta', 'CHECKCARD 0729 DELTA AIR LINES ATLANTA GA'))
      .toBe(canonicalMerchant('Delta Air Lines', 'DELTA AIR LINES'))
    expect(canonicalMerchant('Trader Joes #512', "CHECKCARD 0802 TRADER JOE'S #512"))
      .toBe(canonicalMerchant('Trader Joes', 'TRADER JOES #512'))
    expect(canonicalMerchant('Whole Foods Market', 'WHOLE FOODS MARKET'))
      .toBe(canonicalMerchant('Wholefds UNS#1043', 'CHECKCARD 0724 WHOLEFDS UNS#1043'))
  })

  it('leaves an unknown local business exactly as printed', async () => {
    const { canonicalMerchant } = await import('../src/categorize/lexicon')
    expect(canonicalMerchant('Krt Ventures LLC', 'KRT VENTURES LLC')).toBe('Krt Ventures LLC')
  })
})
