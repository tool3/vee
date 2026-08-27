/**
 * Turning one correction into a rule that covers its siblings.
 *
 * Categorising "ELEVEN FORT MYERS" as Auto & Gas should obviously also settle
 * "ELEVEN ORLANDO" — they are the same chain with a town stapled on. The shared
 * part is what deserves to become the rule, so it is found by looking at what
 * this name has in common with the other names still waiting.
 */

const NOISE_PREFIX = [
  /^CHECKCARD\s+\d{4}\s+/i,
  /^PURCHASE\s+\d{4}\s+/i,
  /^POS\s+(DEBIT|PURCHASE)\s+/i,
  /^DEBIT\s+CARD\s+PURCHASE\s+/i,
  /^RECURRING\s+(CHECKCARD|PAYMENT)\s+\d{0,4}\s*/i,
  /^(SQ|TST|PY|SP|PAYPAL|ACI|IN)\s*\*\s*/i,
]

const STATE_CODES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS',
  'KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY',
  'NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV',
  'WI','WY','DC',
])

const WEAK = new Set([
  'THE', 'AND', 'FOR', 'INC', 'LLC', 'LTD', 'CORP', 'CO', 'USA', 'COM', 'WWW',
  'POS', 'DEBIT', 'CARD', 'PURCHASE', 'PAYMENT', 'RECURRING', 'PENDING',
  'CHECKCARD', 'ONLINE', 'STORE', 'NO', 'ST', 'AVE', 'US', 'INTL',
])

/** The parts of a descriptor that identify a business rather than a branch. */
export function significantTokens(raw: string): string[] {
  const stripped = NOISE_PREFIX.reduce((s, re) => s.replace(re, ''), (raw ?? '').trim())
  const tokens = stripped
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !/\d/.test(w))
  const withoutTrailingState =
    tokens.length > 1 && STATE_CODES.has(tokens[tokens.length - 1]!)
      ? tokens.slice(0, -1)
      : tokens
  return withoutTrailingState.filter((w) => !WEAK.has(w))
}

/** Contiguous runs of up to three tokens, longest and earliest first. */
function candidateRuns(tokens: string[]): string[][] {
  return tokens
    .flatMap((_, i) =>
      [3, 2, 1]
        .filter((n) => i + n <= tokens.length)
        .map((n) => tokens.slice(i, i + n)),
    )
    .filter((run) => run.join('').length >= 4)
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A rule pattern that matches this run on word boundaries, spacing tolerant. */
export const runToPattern = (run: string[]): string =>
  `/\\b${run.map(escapeRe).join('\\s+')}\\b/i`

export interface PatternSuggestion {
  /** Ready to store as a rule pattern. */
  pattern: string
  /** The tokens it was built from, for a plain-language explanation. */
  phrase: string
  /** Other names in the waiting list this would also settle. */
  alsoMatches: string[]
}

/**
 * Build the pattern to offer when a category is set on `name`.
 *
 * A run that settles other waiting names beats one that settles only this one,
 * and among runs that cover the same names the longer one wins — "ELEVEN" is
 * preferred over "EL", but "JOE COFFEE ROASTERS" is not narrowed to "JOE" when
 * both cover the same rows.
 */
export function derivePattern(name: string, siblings: string[] = []): PatternSuggestion {
  const tokens = significantTokens(name)
  if (tokens.length === 0) {
    return { pattern: (name ?? '').trim(), phrase: (name ?? '').trim(), alsoMatches: [] }
  }

  const others = siblings.filter((s) => s !== name)
  const scored = candidateRuns(tokens).map((run) => {
    const re = new RegExp(`\\b${run.map(escapeRe).join('\\s+')}\\b`, 'i')
    return { run, hits: others.filter((o) => re.test(o)) }
  })

  const best = scored.reduce((champion, next) => {
    if (!champion) return next
    if (next.hits.length !== champion.hits.length) {
      return next.hits.length > champion.hits.length ? next : champion
    }
    return next.run.length > champion.run.length ? next : champion
  }, scored[0])

  const chosen = best ?? { run: tokens.slice(0, 2), hits: [] }
  return {
    pattern: runToPattern(chosen.run),
    phrase: chosen.run.join(' '),
    alsoMatches: chosen.hits,
  }
}

/** Does a stored rule pattern match this text? Mirrors the engine's compiler. */
export function patternMatches(pattern: string, haystack: string): boolean {
  const m = /^\/(.*)\/([a-z]*)$/s.exec(pattern)
  if (m) {
    try {
      return new RegExp(m[1]!, m[2]!.includes('i') ? m[2]! : `${m[2]!}i`).test(haystack)
    } catch {
      return haystack.toLowerCase().includes(pattern.toLowerCase())
    }
  }
  return haystack.toLowerCase().includes(pattern.toLowerCase())
}
