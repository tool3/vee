import type { ParseResult, Rule } from '../types'
import { classify, compileRules } from '../categorize/engine'
import { parseCSV, type Table } from './table'
import { parseTable } from './rowParsers'
import { parsePdf } from './pdf'
import { readWorkbook } from './sheet'
import { disambiguate } from './dedupe'

export type { Table }
export { mergeTxns } from './dedupe'
export type { DuplicateNote, MergeResult } from './dedupe'

const isPdf = (f: File): boolean =>
  f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

const isSheet = (f: File): boolean =>
  /\.(xlsx|xlsm|xls|xlsb|ods)$/i.test(f.name) ||
  f.type.includes('spreadsheetml') ||
  f.type === 'application/vnd.ms-excel'

const isText = (f: File): boolean =>
  /\.(csv|tsv|txt|qfx|ofx)$/i.test(f.name) || f.type.startsWith('text/')

/** Parse one dropped file into one or more results (a workbook can hold sheets). */
export async function parseFile(file: File): Promise<ParseResult[]> {
  if (isPdf(file)) return [await parsePdf(file)]

  if (isSheet(file)) {
    try {
      const tables = await readWorkbook(file, file.name)
      const results = tables.filter((t) => t.rows.length > 0).map(parseTable)
      return results.length ? results : [emptyResult(file.name, 'The workbook had no readable sheets.')]
    } catch (err) {
      return [emptyResult(file.name, `Could not read the spreadsheet: ${(err as Error).message}`)]
    }
  }

  if (isText(file)) {
    const text = await file.text()
    if (/^OFXHEADER|<OFX>/i.test(text.slice(0, 400))) {
      return [emptyResult(file.name, 'OFX/QFX is not supported yet — use the CSV export for this account.')]
    }
    return [parseTable(parseCSV(text, file.name))]
  }

  return [emptyResult(file.name, 'Unsupported file type. Drop a CSV, XLSX or PDF statement.')]
}

function emptyResult(sourceFile: string, message: string): ParseResult {
  return {
    txns: [], accounts: [], format: 'unknown', sourceFile,
    warnings: [{ level: 'error', message }],
  }
}

/** Run classification over freshly parsed rows. */
export function classifyResult(result: ParseResult, rules: Rule[]): ParseResult {
  const compiled = compileRules(rules)
  const byId = new Map(result.accounts.map((a) => [a.id, a]))
  const txns = result.txns.map((t) => {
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
    )
    return { ...t, ...c }
  })
  return { ...result, txns: disambiguate(txns) }
}
