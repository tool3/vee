import type { Account, Txn } from '../types'
import { cents } from '../lib/money'
import { monthKey, monthRange } from '../lib/dates'
import { canonicalMerchant } from '../categorize/lexicon'

export interface Totals {
  /** Net third-party outflow: spend minus refunds. The "what left me" number. */
  netSpend: number
  grossSpend: number
  refunds: number
  income: number
  /** Income matched to an employer you named. */
  salary: number
  /** Income that arrived but was not identifiable as pay. */
  otherIncome: number
  /** Both legs: the debit from checking and the credit landing on the card. */
  cardPayments: number
  /**
   * Just the outbound leg - the money that actually moved to pay cards. This
   * is the number worth showing; the two-legged total double counts by design.
   */
  cardPaymentsOut: number
  transfers: number
  transfersOut: number
  /** netSpend / income. null when there is no income in the window. */
  spendRatio: number | null
  /** netSpend / salary. null when no employer pay was found. */
  spendRatioSalary: number | null
  /** 1 - spendRatio. Negative when outflow exceeded income. */
  savingsRate: number | null
  net: number
  txnCount: number
}

/** Which denominator the headline ratio is measured against. */
export type RatioBasis = 'income' | 'salary'

export interface SalaryProfile {
  /** Employer names that actually matched something. */
  employers: string[]
  deposits: number
  /** Typical pay per month: the median of the months that look complete. */
  monthlyMedian: number | null
  /** Typical single deposit, for spotting a raise or a missed cheque. */
  perDeposit: number | null
  /** Deposits per month, rounded - 1 monthly, 2 semi-monthly, ~2.17 biweekly. */
  cadence: 'monthly' | 'semi-monthly' | 'biweekly' | 'weekly' | 'irregular' | null
  byMonth: { key: string; amount: number; deposits: number }[]
}

export interface CategoryTotal {
  category: string
  amount: number
  share: number
  count: number
  /** Per-account split, keyed by accountId. */
  byAccount: Record<string, number>
}

export interface AccountTotal {
  accountId: string
  label: string
  kind: Account['kind']
  institution: string
  amount: number
  share: number
  count: number
}

export interface MonthTotal {
  key: string
  spend: number
  income: number
  salary: number
  /** Spend attributed per account, so a month can be broken down by source. */
  byAccount: Record<string, number>
  /** netSpend / income for this month alone. */
  ratio: number | null
  /** True when the imported data does not cover the whole calendar month. */
  partial: boolean
}

export interface RankedItem {
  label: string
  amount: number
  share: number
  count: number
}

export interface Analysis {
  totals: Totals
  categories: CategoryTotal[]
  /** Spend rolled up by merchant - "where did it go" in everyday terms. */
  merchants: RankedItem[]
  /** category -> month -> amount, for the month-over-month comparison view. */
  categoriesByMonth: Record<string, Record<string, number>>
  accounts: AccountTotal[]
  months: MonthTotal[]
  /** Largest single outflows, for the "where did it actually go" question. */
  topTxns: Txn[]
  uncategorized: { count: number; amount: number }
  lowConfidence: number
  dateRange: { from: string; to: string } | null
  salaryProfile: SalaryProfile
}

const SPENDING: Txn['flow'][] = ['spend', 'refund']

export function analyze(txns: Txn[], accounts: Account[]): Analysis {
  const accountById = new Map(accounts.map((a) => [a.id, a]))

  let grossSpend = 0, refunds = 0, income = 0, salary = 0
  let cardPayments = 0, cardPaymentsOut = 0, transfers = 0, transfersOut = 0
  for (const t of txns) {
    switch (t.flow) {
      case 'spend': grossSpend += t.amount; break
      case 'refund': refunds += -t.amount; break
      case 'income':
        income += -t.amount
        if (t.salary) salary += -t.amount
        break
      case 'card_payment':
        cardPayments += Math.abs(t.amount)
        if (t.amount > 0) cardPaymentsOut += t.amount
        break
      case 'transfer':
        transfers += Math.abs(t.amount)
        if (t.amount > 0) transfersOut += t.amount
        break
    }
  }
  grossSpend = cents(grossSpend)
  refunds = cents(refunds)
  income = cents(income)
  salary = cents(salary)
  const netSpend = cents(grossSpend - refunds)

  const totals: Totals = {
    netSpend,
    grossSpend,
    refunds,
    income,
    salary,
    otherIncome: cents(income - salary),
    cardPayments: cents(cardPayments),
    cardPaymentsOut: cents(cardPaymentsOut),
    transfers: cents(transfers),
    transfersOut: cents(transfersOut),
    spendRatio: income > 0 ? netSpend / income : null,
    spendRatioSalary: salary > 0 ? netSpend / salary : null,
    savingsRate: income > 0 ? 1 - netSpend / income : null,
    net: cents(income - netSpend),
    txnCount: txns.length,
  }

  // ---- categories -------------------------------------------------------
  const catMap = new Map<string, CategoryTotal>()
  for (const t of txns) {
    if (!SPENDING.includes(t.flow)) continue
    const entry = catMap.get(t.category) ?? {
      category: t.category, amount: 0, share: 0, count: 0, byAccount: {},
    }
    entry.amount += t.amount
    entry.count += 1
    entry.byAccount[t.accountId] = cents((entry.byAccount[t.accountId] ?? 0) + t.amount)
    catMap.set(t.category, entry)
  }
  const categories = [...catMap.values()]
    .map((c) => ({ ...c, amount: cents(c.amount) }))
    .filter((c) => Math.abs(c.amount) >= 0.005)
    .sort((a, b) => b.amount - a.amount)
    .map((c) => ({ ...c, share: netSpend > 0 ? c.amount / netSpend : 0 }))

  // ---- accounts (funding source) ---------------------------------------
  const acctMap = new Map<string, AccountTotal>()
  for (const t of txns) {
    if (!SPENDING.includes(t.flow)) continue
    const acct = accountById.get(t.accountId)
    const entry = acctMap.get(t.accountId) ?? {
      accountId: t.accountId,
      label: acct?.label ?? t.accountId,
      kind: acct?.kind ?? 'checking',
      institution: acct?.institution ?? 'Unknown',
      amount: 0, share: 0, count: 0,
    }
    entry.amount += t.amount
    entry.count += 1
    acctMap.set(t.accountId, entry)
  }
  const accountTotals = [...acctMap.values()]
    .map((a) => ({ ...a, amount: cents(a.amount) }))
    .sort((a, b) => b.amount - a.amount)
    .map((a) => ({ ...a, share: netSpend > 0 ? a.amount / netSpend : 0 }))

  // ---- monthly trend ----------------------------------------------------
  const dates = txns.map((t) => t.date).sort()
  const from = dates[0]
  const to = dates[dates.length - 1]
  const months: MonthTotal[] = []
  if (from && to) {
    const buckets = new Map<string, MonthTotal>()
    for (const k of monthRange(from, to)) {
      buckets.set(k, {
        key: k, spend: 0, income: 0, salary: 0, byAccount: {}, ratio: null, partial: false,
      })
    }
    for (const t of txns) {
      const b = buckets.get(monthKey(t.date))
      if (!b) continue
      // Spend and refund are handled together: the sign of `amount` already
      // says which way the money went, so a refund reduces both the month's
      // spend and its account's share. Subtracting it from one and adding it
      // to the other is how a month stops reconciling with its own breakdown.
      if (t.flow === 'spend' || t.flow === 'refund') {
        b.spend += t.amount
        b.byAccount[t.accountId] = (b.byAccount[t.accountId] ?? 0) + t.amount
      } else if (t.flow === 'income') {
        b.income += -t.amount
        if (t.salary) b.salary += -t.amount
      }
    }
    months.push(...[...buckets.values()].map((b) => {
      const spend = cents(b.spend)
      const income = cents(b.income)
      return {
        key: b.key,
        spend,
        income,
        salary: cents(b.salary),
        byAccount: Object.fromEntries(
          Object.entries(b.byAccount).map(([k, v]) => [k, cents(v)]),
        ),
        ratio: income > 0 ? spend / income : null,
        // The first and last month of an import are usually clipped by the
        // statement period, so flag them rather than let a half month read as
        // a cheap month.
        partial: isPartialMonth(b.key, from, to),
      }
    }))
  }

  // ---- merchants --------------------------------------------------------
  const merchMap = new Map<string, RankedItem>()
  for (const t of txns) {
    if (!SPENDING.includes(t.flow)) continue
    // Fold a bank's spelling variants onto one recognisable name, so a
    // company does not appear three times, each looking smaller than it is.
    const label = canonicalMerchant(t.merchant, t.description)
    const entry = merchMap.get(label.toLowerCase()) ?? { label, amount: 0, share: 0, count: 0 }
    entry.amount += t.amount
    entry.count += 1
    merchMap.set(label.toLowerCase(), entry)
  }
  const merchants = [...merchMap.values()]
    .map((m) => ({ ...m, amount: cents(m.amount) }))
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((m) => ({ ...m, share: netSpend > 0 ? m.amount / netSpend : 0 }))

  // ---- category x month, for comparing one month against another --------
  const categoriesByMonth: Record<string, Record<string, number>> = {}
  for (const t of txns) {
    if (!SPENDING.includes(t.flow)) continue
    const mk = monthKey(t.date)
    const row = (categoriesByMonth[t.category] ??= {})
    row[mk] = cents((row[mk] ?? 0) + t.amount)
  }

  const topTxns = txns
    .filter((t) => t.flow === 'spend')
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 12)

  const uncat = txns.filter((t) => SPENDING.includes(t.flow) && t.category === 'Uncategorized')

  return {
    totals,
    categories,
    merchants,
    categoriesByMonth,
    accounts: accountTotals,
    months,
    topTxns,
    uncategorized: {
      count: uncat.length,
      amount: cents(uncat.reduce((s, t) => s + t.amount, 0)),
    },
    lowConfidence: txns.filter((t) => t.confidence === 'low').length,
    dateRange: from && to ? { from, to } : null,
    salaryProfile: profileSalary(txns, months),
  }
}

/** Does the imported window cover this whole calendar month? */
function isPartialMonth(key: string, from: string, to: string): boolean {
  const y = +key.slice(0, 4)
  const m = +key.slice(5, 7)
  const firstOfMonth = `${key}-01`
  const lastOfMonth = `${key}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
  return from > firstOfMonth || to < lastOfMonth
}

/**
 * Build the salary picture from rows tagged as employer pay.
 *
 * The typical month is a MEDIAN over months that look complete: a mean would
 * be dragged down by a clipped first or last statement period, and a biweekly
 * schedule puts three cheques in a couple of months a year, which would drag
 * it up.
 */
function profileSalary(txns: Txn[], months: MonthTotal[]): SalaryProfile {
  const pay = txns.filter((t) => t.flow === 'income' && t.salary)
  const employers = [...new Set(pay.map((t) => t.merchant || t.description))].sort()

  const byMonth = months
    .map((m) => ({
      key: m.key,
      amount: m.salary,
      deposits: pay.filter((t) => monthKey(t.date) === m.key).length,
      partial: m.partial,
    }))
    .filter((m) => m.deposits > 0)

  const complete = byMonth.filter((m) => !m.partial)
  const basis = complete.length > 0 ? complete : byMonth
  const amounts = basis.map((m) => m.amount).sort((x, y) => x - y)

  const median = (xs: number[]): number | null => {
    if (xs.length === 0) return null
    const mid = Math.floor(xs.length / 2)
    return xs.length % 2 ? xs[mid]! : cents(((xs[mid - 1] ?? 0) + (xs[mid] ?? 0)) / 2)
  }

  const perDeposit = median([...pay.map((t) => -t.amount)].sort((x, y) => x - y))
  const depositsPerMonth =
    basis.length > 0 ? basis.reduce((s, m) => s + m.deposits, 0) / basis.length : 0

  let cadence: SalaryProfile['cadence'] = null
  if (pay.length > 0) {
    if (basis.length === 0) cadence = 'irregular'
    else if (depositsPerMonth < 1.4) cadence = 'monthly'
    else if (depositsPerMonth < 2.1) cadence = 'semi-monthly'
    else if (depositsPerMonth < 2.6) cadence = 'biweekly'
    else if (depositsPerMonth < 5) cadence = 'weekly'
    else cadence = 'irregular'
  }

  return {
    employers,
    deposits: pay.length,
    monthlyMedian: median(amounts),
    perDeposit,
    cadence,
    byMonth: byMonth.map(({ key, amount, deposits }) => ({ key, amount, deposits })),
  }
}

/** Category × account matrix for the crosstab view. */
export function crosstab(
  categories: CategoryTotal[],
  accounts: AccountTotal[],
): { rows: { category: string; cells: number[]; total: number }[]; columns: AccountTotal[] } {
  const columns = accounts
  const rows = categories.map((c) => ({
    category: c.category,
    cells: columns.map((a) => c.byAccount[a.accountId] ?? 0),
    total: c.amount,
  }))
  return { rows, columns }
}
