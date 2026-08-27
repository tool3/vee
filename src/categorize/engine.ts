import type { Account, Flow, Rule, Txn } from '../types'
import { FALLBACK, ISSUER_CATEGORY_MAP } from './categories'
import { lookupOffline } from './lexicon'

/** Compile a rule pattern once. "/re/flags" -> RegExp, anything else -> substring. */
function compile(pattern: string): (haystack: string) => boolean {
  const m = /^\/(.*)\/([a-z]*)$/s.exec(pattern)
  if (m) {
    try {
      const re = new RegExp(m[1]!, m[2]!.includes('i') ? m[2]! : `${m[2]!}i`)
      return (h) => re.test(h)
    } catch {
      // Fall through to substring on an invalid regex rather than throwing
      // mid-import - a bad hand-written rule should not lose the file.
    }
  }
  const needle = pattern.toLowerCase()
  return (h) => h.toLowerCase().includes(needle)
}

export interface CompiledRule {
  rule: Rule
  test: (haystack: string) => boolean
}

export function compileRules(rules: Rule[]): CompiledRule[] {
  return rules.filter((r) => r.enabled).map((rule) => ({ rule, test: compile(rule.pattern) }))
}

export interface Classification {
  category: string
  categorySource: Txn['categorySource']
  flow: Flow
  salary?: boolean
}

/**
 * The one place spend-vs-not is decided.
 *
 * Order of authority:
 *   1. a matching rule (rules can force a flow - transfers, card payments)
 *   2. the issuer's own category (Apple Card supplies one)
 *   3. sign + account type
 *
 * `amount` is already normalised: positive = money out.
 */
/** Merchant key -> category, from the optional online lookup. */
export type LookupCache = Record<string, string>

/** Normalised key used by both the lookup cache and the "unknown merchants" list. */
export function merchantKey(merchant: string, description: string): string {
  const base = (merchant || description || '').toLowerCase()
  return base
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)
}

export function classify(
  input: {
    description: string
    merchant: string
    amount: number
    issuerCategory?: string
    issuerType?: string
  },
  account: Account,
  rules: CompiledRule[],
  lookups: LookupCache = {},
): Classification {
  const hay = `${input.description} ${input.merchant}`.trim()

  for (const { rule, test } of rules) {
    if (!test(hay)) continue

    // A rule that forces a flow wins outright.
    if (rule.flow) {
      // Guard: an "Income" rule matching an outflow is a false positive
      // (e.g. a merchant literally named "Payroll Services" that you PAID).
      // Keep the category, drop the flow claim.
      if (rule.flow === 'income' && input.amount > 0) {
        return { category: rule.category, categorySource: 'rule', flow: 'spend' }
      }
      return {
        category: rule.category,
        categorySource: 'rule',
        flow: rule.flow,
        ...(rule.tag === 'salary' && rule.flow === 'income' ? { salary: true } : {}),
      }
    }

    return {
      category: rule.category,
      categorySource: 'rule',
      flow: defaultFlow(input.amount, account),
    }
  }

  // Apple Card marks payments and refunds explicitly in its Type column.
  const type = input.issuerType?.toLowerCase() ?? ''
  if (type === 'payment') {
    return { category: 'Card Payments', categorySource: 'issuer', flow: 'card_payment' }
  }

  const flow = defaultFlow(input.amount, account)

  // A known brand beats the issuer's coarse label ("Other", "Merchandise").
  const brand = lookupOffline(input.merchant, input.description)
  if (brand?.via === 'brand') {
    return { category: brand.category, categorySource: 'lexicon', flow }
  }

  const issuer = input.issuerCategory?.trim().toLowerCase()
  if (issuer) {
    const mapped = ISSUER_CATEGORY_MAP[issuer]
    if (mapped) return { category: mapped, categorySource: 'issuer', flow }
  }

  // "... PIZZERIA", "... DENTAL", "... AIRWAYS" - the business type is in the name.
  if (brand?.via === 'shape') {
    return { category: brand.category, categorySource: 'shape', flow }
  }

  const looked = lookups[merchantKey(input.merchant, input.description)]
  if (looked) return { category: looked, categorySource: 'online', flow }

  return { category: FALLBACK, categorySource: 'fallback', flow }
}

function defaultFlow(amount: number, account: Account): Flow {
  if (amount > 0) return 'spend'
  // Money in. On a card that is a refund; on checking it is income we could
  // not identify - call it income and let the review panel catch it.
  return account.kind === 'credit' ? 'refund' : 'income'
}

/** Re-run classification over an existing ledger, preserving manual overrides. */
export function recategorize(
  txns: Txn[],
  accounts: Account[],
  rules: Rule[],
  lookups: LookupCache = {},
): Txn[] {
  const compiled = compileRules(rules)
  const byId = new Map(accounts.map((a) => [a.id, a]))
  return txns.map((t) => {
    if (t.categorySource === 'manual' && t.flowSource === 'manual') return t
    const account = byId.get(t.accountId)
    if (!account) return t
    const c = classify(
      {
        description: t.description,
        merchant: t.merchant,
        amount: t.amount,
        ...(t.issuerCategory ? { issuerCategory: t.issuerCategory } : {}),
        ...(t.issuerType ? { issuerType: t.issuerType } : {}),
      },
      account,
      compiled,
      lookups,
    )
    return {
      ...t,
      category: t.categorySource === 'manual' ? t.category : c.category,
      categorySource: t.categorySource === 'manual' ? 'manual' : c.categorySource,
      flow: t.flowSource === 'manual' ? t.flow : c.flow,
      salary: t.flowSource === 'manual' ? t.salary : c.salary === true,
    }
  })
}
