import type { Account, ParseResult, ParseWarning, Txn } from '../types'
import { parseAmount, cents } from '../lib/money'
import { parseDate } from '../lib/dates'
import { txnId } from '../lib/hash'
import { cleanMerchant } from './text'
import { cell, findHeaderRow, type Table } from './table'

/**
 * Every row parser produces txns whose `amount` is POSITIVE FOR MONEY OUT,
 * regardless of the sign convention the institution used. That normalisation
 * happens here and nowhere else.
 */

export interface RowParser {
  id: string
  label: string
  /** Cheap check: can this parser claim the table? */
  detect: (t: Table) => boolean
  parse: (t: Table) => ParseResult
}

const emptyish = (row: string[] | undefined): boolean =>
  !row || row.every((c) => !c || !c.trim())

function makeTxn(args: {
  date: string
  postedDate?: string
  description: string
  amountOut: number
  accountId: string
  sourceFile: string
  issuerCategory?: string
  issuerType?: string
  /** Use when the export already supplies a clean merchant name. */
  merchant?: string
  confidence?: Txn['confidence']
}): Omit<Txn, 'category' | 'categorySource' | 'flow'> {
  const merchant = args.merchant?.trim() || cleanMerchant(args.description)
  return {
    id: txnId([args.accountId, args.date, args.description, args.amountOut.toFixed(2)]),
    date: args.date,
    ...(args.postedDate ? { postedDate: args.postedDate } : {}),
    description: args.description.replace(/\s+/g, ' ').trim(),
    merchant,
    amount: cents(args.amountOut),
    accountId: args.accountId,
    sourceFile: args.sourceFile,
    ...(args.issuerCategory ? { issuerCategory: args.issuerCategory } : {}),
    ...(args.issuerType ? { issuerType: args.issuerType } : {}),
    confidence: args.confidence ?? 'high',
  } as Omit<Txn, 'category' | 'categorySource' | 'flow'>
}

// ---------------------------------------------------------------------------
// Checking / savings export with a running-balance column. Bank of America
// prints this shape and so do several others, which is why the label people
// see comes from the filename rather than from the layout.
//
//   Description,,Summary Amt.
//   Beginning balance as of 08/01/2026,,"3,201.44"
//   Total credits,,"6,000.00"
//   ...blank line...
//   Date,Description,Amount,Running Bal.
//   08/02/2026,"CHECKCARD 0801 TRADER JOE'S",-64.12,"3,137.32"
//
// Debits are NEGATIVE in this export, so money-out = -amount.
// ---------------------------------------------------------------------------
export const bofaDepositCsv: RowParser = {
  id: 'boa-deposit',
  label: 'Checking or savings (running balance)',
  detect: (t) => {
    const h = findHeaderRow(t.rows, ['Date', 'Description', 'Amount', 'Running Bal'])
    return h !== null
  },
  parse: (t) => {
    const warnings: ParseWarning[] = []
    const h = findHeaderRow(t.rows, ['Date', 'Description', 'Amount', 'Running Bal'])!
    // The id is a stable internal key, not a claim about the bank: the PDF
    // reader uses the same one so a statement imported both ways lands on one
    // account. The LABEL is what people see, so it only says what we know.
    const institution = institutionFromName(t.sourceFile)
    const account: Account = {
      id: 'boa-deposit',
      institution: institution || 'Unknown',
      kind: 'checking',
      label: institution ? `${institution} Checking` : 'Checking',
    }

    const txns: Omit<Txn, 'category' | 'categorySource' | 'flow'>[] = []
    for (let i = h.index + 1; i < t.rows.length; i++) {
      const row = t.rows[i]
      if (emptyish(row)) continue
      const dateRaw = cell(row, h.map['Date'])
      const desc = cell(row, h.map['Description'])
      const amtRaw = cell(row, h.map['Amount'])

      // The balance-carry row has a date and description but no amount.
      if (!amtRaw) continue
      const date = parseDate(dateRaw)
      const amt = parseAmount(amtRaw)
      if (!date || amt === null) {
        warnings.push({ level: 'warn', message: `Skipped unreadable row ${i + 1}: "${dateRaw} ${desc}"` })
        continue
      }
      if (/^beginning balance|^ending balance/i.test(desc)) continue

      txns.push(
        makeTxn({
          date,
          description: desc,
          amountOut: -amt, // flip: negative in file = debit = money out
          accountId: account.id,
          sourceFile: t.sourceFile,
        }),
      )
    }

    // Reconcile against the summary preamble when it is present.
    const reconcile: ParseResult['reconcile'] = []
    const stated = scrapeSummary(t.rows, h.index)
    const parsedDebits = cents(txns.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0))
    const parsedCredits = cents(txns.filter((x) => x.amount < 0).reduce((s, x) => s - x.amount, 0))
    if (stated.debits !== null) reconcile.push({ label: 'Total debits', stated: stated.debits, parsed: parsedDebits })
    if (stated.credits !== null) reconcile.push({ label: 'Total credits', stated: stated.credits, parsed: parsedCredits })

    return {
      txns: txns as Txn[],
      accounts: [account],
      warnings,
      format: bofaDepositCsv.label,
      sourceFile: t.sourceFile,
      ...(reconcile.length ? { reconcile } : {}),
    }
  },
}

function scrapeSummary(rows: string[][], before: number): { debits: number | null; credits: number | null } {
  let debits: number | null = null
  let credits: number | null = null
  for (let i = 0; i < before; i++) {
    const row = rows[i]
    if (!row) continue
    const label = (row[0] ?? '').toLowerCase()
    const value = row.slice(1).map((c) => parseAmount(c)).find((v) => v !== null && v !== 0)
    if (value === null || value === undefined) continue
    if (label.includes('total debits')) debits = Math.abs(value)
    else if (label.includes('total credits')) credits = Math.abs(value)
  }
  return { debits, credits }
}

// ---------------------------------------------------------------------------
// Credit card export keyed on Posted Date / Payee.
//   Posted Date,Reference Number,Payee,Address,Amount
// Purchases are NEGATIVE here too.
// ---------------------------------------------------------------------------
export const bofaCreditCsv: RowParser = {
  id: 'boa-credit',
  label: 'Credit card (posted date and payee)',
  detect: (t) => findHeaderRow(t.rows, ['Posted Date', 'Payee', 'Amount']) !== null,
  parse: (t) => {
    const warnings: ParseWarning[] = []
    const h = findHeaderRow(t.rows, ['Posted Date', 'Payee', 'Amount'])!
    const ref = findHeaderRow(t.rows, ['Reference Number'])
    const institution = institutionFromName(t.sourceFile)
    const account: Account = {
      id: 'boa-credit',
      institution: institution || 'Unknown',
      kind: 'credit',
      label: institution ? `${institution} Card` : 'Credit Card',
    }

    const txns: Omit<Txn, 'category' | 'categorySource' | 'flow'>[] = []
    for (let i = h.index + 1; i < t.rows.length; i++) {
      const row = t.rows[i]
      if (emptyish(row)) continue
      const date = parseDate(cell(row, h.map['Posted Date']))
      const desc = cell(row, h.map['Payee'])
      const amt = parseAmount(cell(row, h.map['Amount']))
      if (!date || amt === null || !desc) {
        if (!emptyish(row)) {
          warnings.push({ level: 'warn', message: `Skipped unreadable row ${i + 1}` })
        }
        continue
      }
      const refNo = ref ? cell(row, ref.map['Reference Number']) : ''
      txns.push(
        makeTxn({
          date,
          description: refNo ? `${desc}` : desc,
          amountOut: -amt,
          accountId: account.id,
          sourceFile: t.sourceFile,
        }),
      )
    }
    return {
      txns: txns as Txn[],
      accounts: [account],
      warnings,
      format: bofaCreditCsv.label,
      sourceFile: t.sourceFile,
    }
  },
}

// ---------------------------------------------------------------------------
// Credit card export that carries its own Merchant, Category and Type columns
// - the shape Apple Card's "Export Transactions" produces.
//   Transaction Date,Clearing Date,Description,Merchant,Category,Type,
//   Purchased By,Amount (USD)
// Purchases are POSITIVE here; payments and refunds are negative.
// ---------------------------------------------------------------------------
export const appleCardCsv: RowParser = {
  id: 'apple-card',
  label: 'Credit card (merchant and type columns)',
  detect: (t) => findHeaderRow(t.rows, ['Transaction Date', 'Merchant', 'Amount']) !== null,
  parse: (t) => {
    const warnings: ParseWarning[] = []
    const h = findHeaderRow(t.rows, ['Transaction Date', 'Merchant', 'Amount'])!
    const extra = findHeaderRow(t.rows, ['Clearing Date', 'Description', 'Category', 'Type'])
    const institution = institutionFromName(t.sourceFile)
    const account: Account = {
      id: 'apple-card',
      institution: institution || 'Unknown',
      kind: 'credit',
      label: institution ? `${institution}` : 'Credit Card',
    }

    const txns: Omit<Txn, 'category' | 'categorySource' | 'flow'>[] = []
    for (let i = h.index + 1; i < t.rows.length; i++) {
      const row = t.rows[i]
      if (emptyish(row)) continue
      const date = parseDate(cell(row, h.map['Transaction Date']))
      const merchant = cell(row, h.map['Merchant'])
      const desc = extra ? cell(row, extra.map['Description']) : ''
      const amt = parseAmount(cell(row, h.map['Amount']))
      if (!date || amt === null) {
        warnings.push({ level: 'warn', message: `Skipped unreadable row ${i + 1}` })
        continue
      }
      const issuerCat = extra ? cell(row, extra.map['Category']) : ''
      const type = extra ? cell(row, extra.map['Type']) : ''
      const label = merchant || desc || 'Unknown'

      txns.push(
        makeTxn({
          date,
          ...(extra && cell(row, extra.map['Clearing Date'])
            ? { postedDate: parseDate(cell(row, extra.map['Clearing Date'])) ?? undefined }
            : {}),
          description: desc || label,
          // Apple's Merchant column is already a clean display name - use it
          // rather than re-deriving one from the raw descriptor.
          ...(merchant ? { merchant } : {}),
          amountOut: amt, // already positive-for-outflow
          accountId: account.id,
          sourceFile: t.sourceFile,
          ...(issuerCat ? { issuerCategory: issuerCat } : {}),
          ...(type ? { issuerType: type } : {}),
        }),
      )
    }
    return {
      txns: txns as Txn[],
      accounts: [account],
      warnings,
      format: appleCardCsv.label,
      sourceFile: t.sourceFile,
    }
  },
}

// ---------------------------------------------------------------------------
// Any other bank or card with a named header row: Chase, Amex, Citi, Discover,
// Capital One. These all publish a header - they just disagree about what to
// call each column, whether a purchase is positive or negative, and whether
// debits and credits live in one column or two.
//
// Rather than one parser per issuer, match column SYNONYMS and then infer the
// sign convention and the account type from the data itself.
// ---------------------------------------------------------------------------
const norm = (x: string): string => x.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

const DATE_NAMES = ['transactiondate', 'transdate', 'date', 'posteddate', 'postdate', 'postingdate']
const DESC_NAMES = ['description', 'payee', 'merchant', 'name', 'merchantname', 'descriptions', 'details']
const AMOUNT_NAMES = ['amount', 'amountusd', 'transactionamount']
const DEBIT_NAMES = ['debit', 'debits', 'withdrawal', 'withdrawals', 'charges']
const CREDIT_NAMES = ['credit', 'credits', 'deposit', 'deposits', 'payments']
const CATEGORY_NAMES = ['category', 'categories', 'type']

interface NamedLayout {
  headerRow: number
  date: number
  desc: number
  amount: number | null
  debit: number | null
  credit: number | null
  category: number | null
  /** True when a purchase is printed negative (Chase, Amex, BoA). */
  debitsNegative: boolean
  looksLikeCard: boolean
}

function findNamedLayout(t: Table): NamedLayout | null {
  const limit = Math.min(t.rows.length, 30)
  for (let i = 0; i < limit; i++) {
    const row = t.rows[i]
    if (!row || row.length < 2) continue
    const cells = row.map(norm)
    const pick = (names: string[]): number | null => {
      for (const n of names) {
        const at = cells.indexOf(n)
        if (at !== -1) return at
      }
      return null
    }
    const date = pick(DATE_NAMES)
    const desc = pick(DESC_NAMES)
    if (date === null || desc === null) continue

    const amount = pick(AMOUNT_NAMES)
    const debit = pick(DEBIT_NAMES)
    const credit = pick(CREDIT_NAMES)
    if (amount === null && debit === null && credit === null) continue

    const category = pick(CATEGORY_NAMES)
    const body = t.rows.slice(i + 1)

    // Sign convention: whichever direction the bulk of the rows point.
    let neg = 0
    let pos = 0
    if (amount !== null) {
      for (const r of body.slice(0, 300)) {
        const v = parseAmount(cell(r, amount))
        if (v === null || v === 0) continue
        if (v < 0) neg++
        else pos++
      }
    }

    // Account type: a "payment - thank you" style row only exists on a card
    // statement; a payroll descriptor only exists on a deposit account.
    const text = body.slice(0, 400).map((r) => r.join(' ')).join(' \n ')
    const cardish = /payment\s*-?\s*thank\s*you|autopay|payment\s+received|minimum\s+payment|cash\s*back|interest\s+charge/i.test(text)
    const bankish = /payroll|direct\s*dep|dir\s*dep|des:|atm\s+withdrawal|check\s*#?\s*\d/i.test(text)

    return {
      headerRow: i,
      date,
      desc,
      amount,
      debit,
      credit,
      category: category !== null && category !== desc ? category : null,
      debitsNegative: amount === null ? true : neg >= pos,
      looksLikeCard: cardish && !bankish,
    }
  }
  return null
}

function institutionFromName(fileName: string): string {
  const n = fileName.toLowerCase()
  const known: [RegExp, string][] = [
    [/bank.?of.?america|bofa|\bboa\b/, 'Bank of America'],
    [/apple.?card|applecard/, 'Apple Card'],
    [/chase/, 'Chase'],
    [/amex|american.?express/, 'American Express'],
    [/capital.?one|capone/, 'Capital One'],
    [/discover/, 'Discover'],
    [/citi(bank)?/, 'Citi'],
    [/wells.?fargo|wf/, 'Wells Fargo'],
    [/barclay/, 'Barclays'],
    [/schwab/, 'Schwab'],
    [/ally/, 'Ally'],
    [/venmo/, 'Venmo'],
  ]
  for (const [re, label] of known) if (re.test(n)) return label
  return ''
}

/**
 * Multi-month imports from the same card must land on ONE account, so strip
 * the parts of a filename that vary month to month before keying on it.
 */
function accountStem(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\s*·.*$/, '')
    .toLowerCase()
    .replace(/\b(20\d{2}|\d{4}-\d{2}(-\d{2})?)\b/g, ' ')
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, ' ')
    .replace(/\b(statement|transactions?|export|activity|history|download|csv|xlsx)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-\d+$/, '') || 'other'
}

const titleFromStem = (stem: string): string =>
  stem.split('-').filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ')

export const namedColumnsCsv: RowParser = {
  id: 'named-columns',
  label: 'Other institution (named columns)',
  detect: (t) => findNamedLayout(t) !== null,
  parse: (t) => {
    const warnings: ParseWarning[] = []
    const L = findNamedLayout(t)!
    const institution = institutionFromName(t.sourceFile)
    const stem = accountStem(t.sourceFile)
    const kind: Account['kind'] = L.looksLikeCard ? 'credit' : 'checking'
    const account: Account = {
      id: `ext-${stem}`,
      institution: institution || 'Other',
      kind,
      label: institution
        ? `${institution} ${kind === 'credit' ? 'Card' : 'Account'}`
        : titleFromStem(stem),
    }

    warnings.push({
      level: 'info',
      message: `Read with generic column matching (date #${L.date + 1}, description #${L.desc + 1}). Treated as a ${
        kind === 'credit' ? 'credit card' : 'checking account'
      }${L.amount !== null ? `, ${L.debitsNegative ? 'purchases negative' : 'purchases positive'}` : ', separate debit/credit columns'}. Check the account type under Accounts if that is wrong — it decides whether money coming in counts as income or as a refund.`,
    })

    const txns: Omit<Txn, 'category' | 'categorySource' | 'flow'>[] = []
    for (let i = L.headerRow + 1; i < t.rows.length; i++) {
      const row = t.rows[i]
      if (emptyish(row)) continue
      const date = parseDate(cell(row, L.date))
      const desc = cell(row, L.desc)
      if (!date) continue

      let out: number | null = null
      if (L.amount !== null) {
        const v = parseAmount(cell(row, L.amount))
        if (v !== null) out = L.debitsNegative ? -v : v
      }
      if (out === null && (L.debit !== null || L.credit !== null)) {
        const d = L.debit !== null ? parseAmount(cell(row, L.debit)) : null
        const cr = L.credit !== null ? parseAmount(cell(row, L.credit)) : null
        if (d !== null && d !== 0) out = Math.abs(d)
        else if (cr !== null && cr !== 0) out = -Math.abs(cr)
      }
      if (out === null || !desc) continue

      const issuerCat = L.category !== null ? cell(row, L.category) : ''
      txns.push(
        makeTxn({
          date,
          description: desc,
          amountOut: out,
          accountId: account.id,
          sourceFile: t.sourceFile,
          ...(issuerCat && !/^(sale|payment|debit|credit|adjustment)$/i.test(issuerCat)
            ? { issuerCategory: issuerCat }
            : {}),
          ...(issuerCat && /^payment$/i.test(issuerCat) ? { issuerType: 'Payment' } : {}),
        }),
      )
    }

    if (txns.length === 0) {
      warnings.push({ level: 'error', message: 'Matched a header row but read no transactions from it.' })
    }
    return {
      txns: txns as Txn[],
      accounts: [account],
      warnings,
      format: institution
        ? `${institution} (named columns)`
        : namedColumnsCsv.label,
      sourceFile: t.sourceFile,
    }
  },
}

// ---------------------------------------------------------------------------
// Generic fallback: any table with something date-like, something text-like and
// something money-like. Marked low-confidence so the UI asks for a look.
// ---------------------------------------------------------------------------
export const genericTable: RowParser = {
  id: 'generic',
  label: 'Generic table (guessed columns)',
  detect: (t) => guessColumns(t) !== null,
  parse: (t) => {
    const warnings: ParseWarning[] = []
    const g = guessColumns(t)
    if (!g) {
      return {
        txns: [], accounts: [], format: genericTable.label, sourceFile: t.sourceFile,
        warnings: [{ level: 'error', message: 'Could not find date / description / amount columns.' }],
      }
    }
    warnings.push({
      level: 'info',
      message: `Unrecognised format — guessed columns (date #${g.date + 1}, description #${g.desc + 1}, amount #${g.amount + 1}). Check the sign convention below.`,
    })

    const account: Account = {
      id: `other-${t.sourceFile.replace(/\W+/g, '-').toLowerCase()}`,
      institution: 'Other',
      kind: 'checking',
      label: t.sourceFile.replace(/\.[^.]+$/, ''),
    }

    const txns: Omit<Txn, 'category' | 'categorySource' | 'flow'>[] = []
    for (let i = g.firstDataRow; i < t.rows.length; i++) {
      const row = t.rows[i]
      if (emptyish(row)) continue
      const date = parseDate(cell(row, g.date))
      const amt = parseAmount(cell(row, g.amount))
      const desc = cell(row, g.desc)
      if (!date || amt === null) continue
      txns.push(
        makeTxn({
          date, description: desc || 'Unknown',
          amountOut: g.debitsAreNegative ? -amt : amt,
          accountId: account.id, sourceFile: t.sourceFile, confidence: 'low',
        }),
      )
    }
    return { txns: txns as Txn[], accounts: [account], warnings, format: genericTable.label, sourceFile: t.sourceFile }
  },
}

function guessColumns(t: Table): {
  date: number; desc: number; amount: number; firstDataRow: number; debitsAreNegative: boolean
} | null {
  const width = Math.max(0, ...t.rows.map((r) => r.length))
  if (width < 2) return null

  const score = { date: -1, amount: -1, desc: -1 }
  const hits = { date: 0, amount: 0 }
  let firstDataRow = 0

  for (let c = 0; c < width; c++) {
    let dateHits = 0, amtHits = 0, textLen = 0, n = 0
    for (let rIdx = 0; rIdx < Math.min(t.rows.length, 200); rIdx++) {
      const v = cell(t.rows[rIdx], c)
      if (!v) continue
      n++
      if (parseDate(v) !== null && /\d/.test(v)) dateHits++
      else if (parseAmount(v) !== null) amtHits++
      else textLen += v.length
    }
    if (n === 0) continue
    if (dateHits > hits.date && dateHits >= Math.max(2, n * 0.5)) { hits.date = dateHits; score.date = c }
    if (amtHits > hits.amount && amtHits >= Math.max(2, n * 0.5)) { hits.amount = amtHits; score.amount = c }
    if (textLen / n > 6 && score.desc === -1) score.desc = c
  }
  if (score.date === -1 || score.amount === -1) return null
  if (score.desc === -1) score.desc = score.date === 0 ? 1 : 0

  for (let rIdx = 0; rIdx < t.rows.length; rIdx++) {
    if (parseDate(cell(t.rows[rIdx], score.date)) !== null) { firstDataRow = rIdx; break }
  }

  // If most rows are negative, the file uses "debits negative" like BoA.
  let neg = 0, pos = 0
  for (let rIdx = firstDataRow; rIdx < Math.min(t.rows.length, firstDataRow + 200); rIdx++) {
    const v = parseAmount(cell(t.rows[rIdx], score.amount))
    if (v === null || v === 0) continue
    if (v < 0) neg++; else pos++
  }
  return {
    date: score.date, desc: score.desc, amount: score.amount, firstDataRow,
    debitsAreNegative: neg >= pos,
  }
}

/** Detection order matters - specific before generic. */
export const ROW_PARSERS: RowParser[] = [
  bofaDepositCsv,
  bofaCreditCsv,
  appleCardCsv,
  namedColumnsCsv,
  genericTable,
]

export function parseTable(t: Table): ParseResult {
  for (const p of ROW_PARSERS) {
    if (p.detect(t)) return p.parse(t)
  }
  return {
    txns: [], accounts: [], format: 'unknown', sourceFile: t.sourceFile,
    warnings: [{
      level: 'error',
      message: 'Could not find a date, description and amount column in this file.',
    }],
  }
}
