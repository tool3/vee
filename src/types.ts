/** Canonical data model. Everything downstream of a parser speaks this. */

export type AccountKind = 'checking' | 'savings' | 'credit'

export interface Account {
  /** Stable slug, e.g. "boa-checking-1234". Used as the colour/identity key. */
  id: string
  institution: string
  kind: AccountKind
  /** Human label shown in the UI, e.g. "BoA Checking ····1234". */
  label: string
  /** Last 4 digits when the export exposes them. */
  mask?: string
}

/**
 * How a row affects the question "what left me financially?"
 *
 *  spend        - real outflow to a third party. Counts.
 *  refund       - money back from a merchant. Counts, negatively.
 *  income       - money in from outside (payroll, interest, dividends).
 *  card_payment - checking -> your own card, or a payment landing on a card.
 *                 NEVER counts: the underlying purchases already counted.
 *  transfer     - between your own accounts (checking <-> savings). Never counts.
 */
export type Flow = 'spend' | 'refund' | 'income' | 'card_payment' | 'transfer'

export type CategorySource =
  | 'manual'    // you changed it by hand
  | 'rule'      // a rule you wrote, or a built-in one
  | 'lexicon'   // a known brand in the bundled offline dictionary
  | 'issuer'    // the card issuer's own category column
  | 'shape'     // the descriptor looks like a business type ("... PIZZERIA")
  | 'online'    // an opt-in online lookup of the merchant name
  | 'fallback'  // nothing matched

/** Confidence in the parse itself, not the category. */
export type ParseConfidence = 'high' | 'low'

export interface Txn {
  id: string
  /** ISO yyyy-mm-dd, transaction date where available, else posted date. */
  date: string
  postedDate?: string
  /** Raw description straight from the statement. Never rewritten. */
  description: string
  /** Cleaned merchant name, best effort. */
  merchant: string
  /**
   * Normalised so POSITIVE ALWAYS MEANS MONEY LEFT YOU, on every account type.
   * A refund or deposit is negative. This is the single most important
   * invariant in the app - every parser is responsible for it.
   */
  amount: number
  accountId: string
  category: string
  categorySource: CategorySource
  /** The issuer's own category, when the export supplies one (Apple Card does). */
  issuerCategory?: string
  /**
   * The issuer's own row type - Apple Card's "Purchase" / "Payment" / "Refund".
   * Authoritative for spotting a card payment, which must never count as spend.
   */
  issuerType?: string
  flow: Flow
  /** Set when the flow was overridden by hand. */
  flowSource?: 'manual'
  /**
   * True when this row is pay from an employer you named, as opposed to
   * interest, a transfer in, or an unidentified deposit. Lets the ratio be
   * measured against salary rather than every dollar that arrived.
   */
  salary?: boolean
  sourceFile: string
  confidence: ParseConfidence
}

export interface ParseWarning
  { level: 'warn' | 'error' | 'info'; message: string }

export interface ParseResult {
  txns: Txn[]
  accounts: Account[]
  warnings: ParseWarning[]
  /** Which parser claimed the file. */
  format: string
  sourceFile: string
  /**
   * Statement totals scraped from the document, when present, so the UI can
   * reconcile them against the sum of parsed rows. PDFs especially need this.
   */
  reconcile?: { label: string; stated: number; parsed: number }[]
}

export interface Rule {
  id: string
  /** Substring match, case-insensitive. Wrap in / / for a regex. */
  pattern: string
  category: string
  /** Force a flow too - used for transfers and card payments. */
  flow?: Flow
  /** Marks matches as employer pay, so salary can be separated from other income. */
  tag?: 'salary'
  enabled: boolean
  builtin: boolean
  /** Derived from an employer name rather than typed as a rule. */
  employer?: boolean
}
