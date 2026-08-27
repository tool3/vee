/**
 * OPTIONAL online merchant lookup.
 *
 * ── What is sent ──────────────────────────────────────────────────────────
 * Exactly one thing per unknown merchant: a scrubbed merchant NAME, e.g.
 * "lucali" or "sweetgreen".
 *
 * Never sent, under any circumstance: amounts, dates, account names, account
 * or card numbers, reference numbers, balances, your name, how many
 * transactions there were, or anything that ties a name to you. The scrubber
 * below strips digits and store/reference numbers before the name leaves the
 * page, and `assertSafeQuery` refuses to issue a request for anything that
 * still looks like an identifier.
 *
 * ── Why not Google ────────────────────────────────────────────────────────
 * A browser page cannot call Google Search: no CORS headers, and the paid API
 * needs a key that would have to ship in the bundle. Wikidata and Wikipedia
 * both serve CORS-enabled, key-free, anonymous endpoints, which is what makes
 * a client-side lookup possible at all.
 *
 * This is OFF by default and runs only when you press the button.
 */
import { CATEGORIES } from './categories'

export const LOOKUP_HOSTS = ['https://www.wikidata.org', 'https://en.wikipedia.org'] as const

/** Descriptor noise that must never leave the page. */
export function scrubForLookup(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(?:checkcard|purchase|pos|debit|recurring|pending|sq|tst|py|sp|paypal|aci)\b\*?/g, ' ')
    .replace(/[#*]/g, ' ')
    .replace(/\d/g, ' ')                       // every digit: store, card and ref numbers
    .replace(/\b[a-z]{2}\b\s*$/, ' ')          // trailing state code
    .replace(/\b(llc|inc|ltd|corp|co|usa|us|intl)\b/g, ' ')
    .replace(/[^a-z& ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 4)                                // a name, not a sentence
    .join(' ')
}

/** Refuse to send anything that still looks like it could identify a person. */
export function assertSafeQuery(q: string): boolean {
  if (!q || q.length < 3 || q.length > 60) return false
  if (/\d/.test(q)) return false                       // no digits, ever
  if (/[@_/\\]/.test(q)) return false
  if (!/^[a-z& ]+$/.test(q)) return false
  return true
}

/**
 * Keyword → category, applied to the prose description an encyclopedia gives
 * back ("American chain of coffeehouses" → Dining). Ordered: the first match
 * wins, so put the specific shapes before the general ones.
 */
const DESCRIPTION_RULES: { re: RegExp; category: string }[] = [
  { re: /\b(coffee\w*|coffeehouse|caf[eé]s?|espresso|baker\w*|patisserie\w*|tea\s*house)\b/i, category: 'Dining' },
  { re: /\b(restaurant|pizzeria|steakhouse|eatery|diner|bistro|fast[- ]food|food\s*chain|brasserie|taqueria|delicatessen|ice\s*cream|dessert)\b/i, category: 'Dining' },
  { re: /\b(brewery|brewing|winery|distillery|pub|bar\b|cocktail|taproom)\b/i, category: 'Dining' },
  { re: /\b(supermarket|grocery|grocer\w*|greengrocer\w*|food\s*retail|convenience\s*store)\b/i, category: 'Groceries' },
  { re: /\b(airline\w*|air\s*carrier|flag\s*carrier|airport)\b/i, category: 'Travel' },
  { re: /\b(hotel\w*|hospitality\s*(company|chain)|resort|motel|hostel|lodging|vacation\s*rental|travel\s*(agency|company)|cruise)\b/i, category: 'Travel' },
  { re: /\b(pharmac\w*|drugstore|hospital\w*|clinic\w*|healthcare\w*|health\s*care|medical\w*|dental\w*|laborator\w*|diagnostic\w*)\b/i, category: 'Health' },
  { re: /\b(insurance|insurer|assurance)\b/i, category: 'Insurance' },
  { re: /\b(bank|credit\s*union|financial\s*services|payment\s*(processor|company))\b/i, category: 'Fees & Interest' },
  { re: /\b(gas\s*station|petroleum|oil\s*(company|and\s*gas)|fuel|filling\s*station|charging\s*network)\b/i, category: 'Auto & Gas' },
  { re: /\b(automotive|car\s*(dealer|rental|repair|wash)|tire|auto\s*parts)\b/i, category: 'Auto & Gas' },
  { re: /\b(railway|railroad|transit\s*(authority|system)|bus\s*(company|operator)|metro\s*system|ride[- ]?hailing|taxi)\b/i, category: 'Transportation' },
  { re: /\b(telecommunications|mobile\s*network|internet\s*service|broadband\w*|cable\s*television|utility|electric\s*utility|water\s*utility|energy\s*(company|supplier))\b/i, category: 'Utilities' },
  { re: /\b(streaming|video\s*on\s*demand|music\s*service|software|saas|cloud\s*computing|web\s*(host|service)|technology\s*company|social\s*network|newspaper|magazine|publisher)\b/i, category: 'Subscriptions' },
  { re: /\b(gym|fitness|health\s*club|yoga|pilates)\b/i, category: 'Subscriptions' },
  { re: /\b(cinema|movie\s*theat|theatre\s*chain|amusement\s*park|theme\s*park|museum|stadium|arena|video\s*game|entertainment\s*company|record\s*label|ticket)\b/i, category: 'Entertainment' },
  { re: /\b(university|college|school|educational\w*|academy|e-?learning|tutoring)\b/i, category: 'Education' },
  { re: /\b(cosmetics|beauty|salon|barber|spa\b|personal\s*care|skincare)\b/i, category: 'Personal Care' },
  { re: /\b(charity|charitable|non[- ]?profit|foundation|humanitarian\w*|religious\s*(organization|congregation)|church|synagogue|mosque)\b/i, category: 'Gifts & Donations' },
  { re: /\b(home\s*improvement|hardware\s*store|furniture|home\s*furnishing|building\s*materials|real\s*estate|property\s*management)\b/i, category: 'Housing' },
  { re: /\b(clothing|apparel|fashion|footwear|sportswear|retail\w*(er)?\s*(chain|company)?|department\s*store|e-?commerce|online\s*(retail\w*|marketplace)|bookstore|electronics\s*(retail\w*|store))\b/i, category: 'Shopping' },
]

export function categoryFromDescription(text: string): string | null {
  if (!text) return null
  for (const { re, category } of DESCRIPTION_RULES) {
    if (re.test(text)) return category
  }
  // Some entries name the category outright.
  const direct = CATEGORIES.find((c) => new RegExp(`\\b${c.split(' ')[0]}\\b`, 'i').test(text))
  return direct && direct !== 'Uncategorized' ? direct : null
}

export interface LookupOutcome {
  query: string
  category: string | null
  /** The sentence the category was inferred from, shown so you can judge it. */
  evidence: string
  source: 'wikidata' | 'wikipedia' | 'none'
}

interface WikidataResponse {
  search?: { label?: string; description?: string }[]
}
interface WikipediaResponse {
  query?: { search?: { snippet?: string }[] }
}

const jsonWithTimeout = async (url: string, ms: number, signal?: AbortSignal): Promise<unknown> => {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  const onAbort = () => ctl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      // No cookies, no credentials, no referrer - an anonymous read.
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * @param base override the endpoint host (tests point this at a local stub)
 */
export async function lookupMerchant(
  rawName: string,
  opts: { base?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<LookupOutcome> {
  const query = scrubForLookup(rawName)
  const base = opts.base ?? ''
  const timeout = opts.timeoutMs ?? 6000

  if (!assertSafeQuery(query)) {
    return { query, category: null, evidence: 'skipped — not a safe plain name', source: 'none' }
  }
  const q = encodeURIComponent(query)

  // 1) Wikidata: short, structured one-line descriptions. Best signal.
  try {
    const url = `${base || LOOKUP_HOSTS[0]}/w/api.php?action=wbsearchentities&search=${q}&language=en&uselang=en&type=item&limit=5&format=json&origin=*`
    const data = (await jsonWithTimeout(url, timeout, opts.signal)) as WikidataResponse
    for (const hit of data.search ?? []) {
      const evidence = `${hit.label ?? ''} — ${hit.description ?? ''}`.trim()
      const category = categoryFromDescription(hit.description ?? '')
      if (category) return { query, category, evidence, source: 'wikidata' }
    }
  } catch { /* fall through to the second source */ }

  // 2) Wikipedia full-text: catches businesses with no Wikidata description.
  try {
    const url = `${base || LOOKUP_HOSTS[1]}/w/api.php?action=query&list=search&srsearch=${q}&srlimit=3&format=json&origin=*`
    const data = (await jsonWithTimeout(url, timeout, opts.signal)) as WikipediaResponse
    for (const hit of data.query?.search ?? []) {
      const snippet = (hit.snippet ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      const category = categoryFromDescription(snippet)
      if (category) return { query, category, evidence: snippet.slice(0, 160), source: 'wikipedia' }
    }
  } catch { /* nothing found */ }

  return { query, category: null, evidence: 'no match', source: 'none' }
}

/** Run lookups one at a time, politely, reporting progress as they land. */
export async function lookupBatch(
  names: string[],
  onResult: (r: LookupOutcome, index: number) => void,
  opts: { base?: string; signal?: AbortSignal; delayMs?: number } = {},
): Promise<void> {
  const delay = opts.delayMs ?? 180
  for (let i = 0; i < names.length; i++) {
    if (opts.signal?.aborted) return
    const outcome = await lookupMerchant(names[i]!, {
      ...(opts.base !== undefined ? { base: opts.base } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    })
    onResult(outcome, i)
    if (i < names.length - 1) await new Promise((r) => setTimeout(r, delay))
  }
}
