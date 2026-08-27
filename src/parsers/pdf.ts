import type { Account, ParseResult, ParseWarning, Txn } from '../types'
import { cents, parseAmount } from '../lib/money'
import { parseDate } from '../lib/dates'
import { txnId } from '../lib/hash'
import { cleanMerchant } from './text'

/**
 * PDF statements are a layout, not data. We reconstruct text lines from glyph
 * positions and then match per-institution line shapes. This is inherently
 * less reliable than a CSV export, so:
 *   - every row is marked confidence: 'low'
 *   - we scrape the statement's own stated totals and hand them back so the UI
 *     can show a reconciliation check
 * Prefer CSV whenever the institution offers it.
 */

export interface PdfLine { page: number; text: string }

export async function extractLines(file: File): Promise<PdfLine[]> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const data = new Uint8Array(await file.arrayBuffer())
  // Text extraction only: no canvas, no image decoders, no wasm, no remote
  // font or cMap fetches. Nothing here reaches the network.
  const task = pdfjs.getDocument({
    data,
    useWasm: false,
    useWorkerFetch: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    enableXfa: false,
    stopAtErrors: false,
  })
  const doc = await task.promise
  const lines: PdfLine[] = []

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    // Bucket glyph runs by baseline y, then order by x within the line.
    const buckets = new Map<number, { x: number; s: string }[]>()
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue
      const tr = item.transform as number[]
      const x = tr[4] ?? 0
      const y = Math.round((tr[5] ?? 0) * 2) / 2
      const arr = buckets.get(y)
      if (arr) arr.push({ x, s: item.str })
      else buckets.set(y, [{ x, s: item.str }])
    }
    const ys = [...buckets.keys()].sort((a, b) => b - a) // top of page first
    for (const y of ys) {
      const parts = buckets.get(y)!.sort((a, b) => a.x - b.x)
      let text = ''
      let prevEnd = -Infinity
      for (const part of parts) {
        // Insert a space when there is a real horizontal gap.
        if (prevEnd !== -Infinity && part.x - prevEnd > 1.2 && !/\s$/.test(text)) text += ' '
        text += part.s
        prevEnd = part.x + part.s.length * 4
      }
      const cleaned = text.replace(/\s+/g, ' ').trim()
      if (cleaned) lines.push({ page: p, text: cleaned })
    }
    page.cleanup()
  }
  await task.destroy()
  return lines
}

const AMT = String.raw`-?\$?\(?-?[\d,]+\.\d{2}\)?-?`

/** Statement period, used to resolve "MM/DD" dates that carry no year. */
function findStatementYear(lines: PdfLine[]): { year: number; endMonth: number } | null {
  const joined = lines.slice(0, 60).map((l) => l.text).join(' • ')
  let m = /(\w+)\s+(\d{1,2}),?\s*(\d{4})\s*(?:-|–|to|through)\s*(\w+)\s+(\d{1,2}),?\s*(\d{4})/i.exec(joined)
  if (m) return { year: +m[6]!, endMonth: monthFromName(m[4]!) ?? 1 }
  m = /(\d{2})\/(\d{2})\/(\d{4})\s*(?:-|–|to|through)\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(joined)
  if (m) return { year: +m[6]!, endMonth: +m[4]! }
  m = /(?:Statement|Closing)\s+(?:Date|Period).{0,20}?(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i.exec(joined)
  if (m) {
    const yy = +m[3]!
    return { year: yy < 100 ? 2000 + yy : yy, endMonth: +m[1]! }
  }
  const any = /\b(20\d{2})\b/.exec(joined)
  return any ? { year: +any[1]!, endMonth: 12 } : null
}

function monthFromName(name: string): number | null {
  const i = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
    .indexOf(name.slice(0, 3).toLowerCase())
  return i === -1 ? null : i + 1
}

/**
 * A "MM/DD" line in a statement that closes in January can belong to the
 * previous December. Resolve against the closing month.
 */
function resolveYear(month: number, period: { year: number; endMonth: number }): number {
  return month > period.endMonth + 1 ? period.year - 1 : period.year
}

interface PdfShape {
  id: string
  label: string
  institution: string
  kind: Account['kind']
  accountId: string
  detect: (all: string) => boolean
  rows: (lines: PdfLine[], period: { year: number; endMonth: number } | null)
    => { date: string; description: string; amountOut: number }[]
}

const appleCardPdf: PdfShape = {
  id: 'apple-card-pdf',
  label: 'Credit card statement (PDF)',
  institution: 'Apple Card',
  kind: 'credit',
  accountId: 'apple-card',
  detect: (all) => /apple\s*card/i.test(all) && /(goldman\s*sachs|daily\s*cash)/i.test(all),
  rows: (lines, period) => {
    const out: { date: string; description: string; amountOut: number }[] = []
    // "MM/DD/YYYY  MERCHANT  2%  $0.42  $21.00"  (Daily Cash columns optional)
    const re = new RegExp(
      String.raw`^(\d{2}\/\d{2}\/\d{4}|\d{2}\/\d{2})\s+(.+?)\s+(?:(\d{1,2})%\s+\$?[\d,]+\.\d{2}\s+)?(${AMT})$`,
    )
    for (const { text } of lines) {
      const m = re.exec(text)
      if (!m) continue
      const desc = m[2]!.trim()
      if (!desc || /^(total|balance|payment due|previous|interest charged on)/i.test(desc)) continue
      const amt = parseAmount(m[4]!)
      if (amt === null) continue
      const date = parseDate(m[1]!, period?.year)
      if (!date) continue
      // Apple statements show purchases as positive amounts.
      out.push({ date, description: desc, amountOut: amt })
    }
    return out
  },
}

const bofaCreditPdf: PdfShape = {
  id: 'boa-credit-pdf',
  label: 'Credit card statement (PDF)',
  institution: 'Bank of America',
  kind: 'credit',
  accountId: 'boa-credit',
  detect: (all) =>
    /bank\s*of\s*america/i.test(all) &&
    /(transactions|purchases and adjustments|payments and other credits)/i.test(all) &&
    /(total\s+minimum\s+payment|new\s+balance\s+total)/i.test(all),
  rows: (lines, period) => {
    const out: { date: string; description: string; amountOut: number }[] = []
    // "MM/DD MM/DD  MERCHANT NAME  1234  5678  64.12"
    const re = new RegExp(
      String.raw`^(\d{2}\/\d{2})\s+(\d{2}\/\d{2})\s+(.+?)\s+(\d{4})\s+(\d{4})\s+(${AMT})$`,
    )
    // Fallback shape without the two 4-digit columns.
    const re2 = new RegExp(String.raw`^(\d{2}\/\d{2})\s+(\d{2}\/\d{2})\s+(.+?)\s+(${AMT})$`)
    for (const { text } of lines) {
      const m = re.exec(text) ?? re2.exec(text)
      if (!m) continue
      const desc = m[3]!.trim()
      if (!desc || /^(total|subtotal)/i.test(desc)) continue
      const amtStr = m[6] ?? m[4]!
      const amt = parseAmount(amtStr)
      if (amt === null) continue
      const mm = +m[1]!.slice(0, 2)
      const year = period ? resolveYear(mm, period) : new Date().getFullYear()
      const date = parseDate(m[1]!, year)
      if (!date) continue
      // On a BoA card PDF, purchases print as positive and credits carry a
      // trailing or leading minus. Positive here already means money out.
      out.push({ date, description: desc, amountOut: amt })
    }
    return out
  },
}

const bofaDepositPdf: PdfShape = {
  id: 'boa-deposit-pdf',
  label: 'Checking statement (PDF)',
  institution: 'Bank of America',
  kind: 'checking',
  accountId: 'boa-deposit',
  detect: (all) =>
    /bank\s*of\s*america/i.test(all) &&
    /(deposits and other additions|withdrawals and other subtractions|checking\s+summary)/i.test(all),
  rows: (lines, period) => {
    const out: { date: string; description: string; amountOut: number }[] = []
    const re = new RegExp(String.raw`^(\d{2}\/\d{2}\/\d{2,4}|\d{2}\/\d{2})\s+(.+?)\s+(${AMT})$`)
    // Checking statements group rows under section headings; the heading tells
    // us the sign, because the amounts themselves are printed unsigned.
    let sign: 1 | -1 | 0 = 0
    for (const { text } of lines) {
      if (/withdrawals and other subtractions|checks|service fees/i.test(text)) { sign = 1; continue }
      if (/deposits and other additions/i.test(text)) { sign = -1; continue }
      if (/^(daily ledger balances|ending balance)/i.test(text)) { sign = 0; continue }
      if (sign === 0) continue

      const m = re.exec(text)
      if (!m) continue
      const desc = m[2]!.trim()
      if (!desc || /^(total|subtotal|beginning balance|ending balance)/i.test(desc)) continue
      const amt = parseAmount(m[3]!)
      if (amt === null) continue
      const mm = +m[1]!.slice(0, 2)
      const year = period ? resolveYear(mm, period) : new Date().getFullYear()
      const date = parseDate(m[1]!, year)
      if (!date) continue
      out.push({ date, description: desc, amountOut: Math.abs(amt) * sign })
    }
    return out
  },
}

const SHAPES = [appleCardPdf, bofaCreditPdf, bofaDepositPdf]

/** Scrape the statement's own totals so the UI can flag a bad parse. */
function scrapeStatedTotals(lines: PdfLine[]): { label: string; stated: number }[] {
  const out: { label: string; stated: number }[] = []
  const patterns: [string, RegExp][] = [
    ['Total purchases', new RegExp(String.raw`total\s+(?:purchases|charges)\b[^\d-]{0,30}(${AMT})`, 'i')],
    ['Total transactions', new RegExp(String.raw`total\s+transactions\b[^\d-]{0,30}(${AMT})`, 'i')],
    ['Total withdrawals', new RegExp(String.raw`total\s+withdrawals[^\d-]{0,40}(${AMT})`, 'i')],
    ['Total deposits', new RegExp(String.raw`total\s+deposits[^\d-]{0,40}(${AMT})`, 'i')],
  ]
  const joined = lines.map((l) => l.text).join(' • ')
  for (const [label, re] of patterns) {
    const m = re.exec(joined)
    if (!m) continue
    const v = parseAmount(m[1]!)
    if (v !== null && v !== 0) out.push({ label, stated: Math.abs(v) })
  }
  return out
}

export async function parsePdf(file: File): Promise<ParseResult> {
  const warnings: ParseWarning[] = []
  let lines: PdfLine[]
  try {
    lines = await extractLines(file)
  } catch (err) {
    return {
      txns: [], accounts: [], format: 'pdf', sourceFile: file.name,
      warnings: [{ level: 'error', message: `Could not read the PDF: ${(err as Error).message}` }],
    }
  }

  if (lines.length === 0) {
    return {
      txns: [], accounts: [], format: 'pdf', sourceFile: file.name,
      warnings: [{
        level: 'error',
        message: 'No text found — this looks like a scanned image rather than a text PDF. Download the CSV export instead.',
      }],
    }
  }

  const all = lines.map((l) => l.text).join('\n')
  const shape = SHAPES.find((s) => s.detect(all))
  if (!shape) {
    return {
      txns: [], accounts: [], format: 'pdf', sourceFile: file.name,
      warnings: [{
        level: 'error',
        message: 'PDF recognised as a statement but not as Bank of America or Apple Card. Use the CSV export for this account.',
      }],
    }
  }

  const period = findStatementYear(lines)
  if (!period) {
    warnings.push({ level: 'warn', message: 'Could not find the statement period; dates without a year may land in the wrong year.' })
  }

  const rows = shape.rows(lines, period)
  const account: Account = {
    id: shape.accountId,
    institution: shape.institution,
    kind: shape.kind,
    // A PDF names its own issuer in the text, and detection already keyed on
    // that - so unlike a CSV, the institution here is known rather than guessed.
    label: shape.kind === 'credit'
      ? `${shape.institution} Card`.replace('Apple Card Card', 'Apple Card')
      : `${shape.institution} Checking`,
  }

  const txns = rows.map((r) => ({
    id: txnId([account.id, r.date, r.description, r.amountOut.toFixed(2)]),
    date: r.date,
    description: r.description,
    merchant: cleanMerchant(r.description),
    amount: cents(r.amountOut),
    accountId: account.id,
    sourceFile: file.name,
    confidence: 'low' as const,
  })) as Txn[]

  warnings.push({
    level: 'info',
    message: `Read ${txns.length} rows from the PDF layout. PDF parsing is approximate — check the reconciliation below, and prefer the CSV export where the bank offers one.`,
  })

  const stated = scrapeStatedTotals(lines)
  const parsedOut = cents(txns.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0))
  const parsedIn = cents(txns.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0))
  const reconcile = stated.map((s) => ({
    ...s,
    parsed: /deposit/i.test(s.label) ? parsedIn : parsedOut,
  }))

  return {
    txns,
    accounts: [account],
    warnings,
    format: shape.label,
    sourceFile: file.name,
    ...(reconcile.length ? { reconcile } : {}),
  }
}
