import Papa from 'papaparse'

/** A generic rectangular table, whatever the file format was. */
export interface Table {
  rows: string[][]
  sourceFile: string
}

export function parseCSV(text: string, sourceFile: string): Table {
  const out = Papa.parse<string[]>(text, {
    skipEmptyLines: false,
    header: false,
  })
  const rows = (out.data as unknown[][]).map((r) =>
    (Array.isArray(r) ? r : [r]).map((c) => (c === null || c === undefined ? '' : String(c))),
  )
  return { rows, sourceFile }
}

const norm = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

/**
 * Bank exports bury the real header under a summary preamble (BoA checking does
 * exactly this). Find the first row that contains every required column.
 */
export function findHeaderRow(
  rows: string[][],
  required: string[],
  searchLimit = 40,
): { index: number; map: Record<string, number> } | null {
  const want = required.map(norm)
  const limit = Math.min(rows.length, searchLimit)

  for (let i = 0; i < limit; i++) {
    const row = rows[i]
    if (!row) continue
    const cells = row.map(norm)
    const map: Record<string, number> = {}
    let ok = true
    for (let w = 0; w < want.length; w++) {
      const target = want[w]!
      // Exact first, then prefix - "amountusd" must match "amount".
      let at = cells.indexOf(target)
      if (at === -1) at = cells.findIndex((c) => c.startsWith(target) && c.length - target.length <= 6)
      if (at === -1) { ok = false; break }
      map[required[w]!] = at
    }
    if (ok) return { index: i, map }
  }
  return null
}

export const cell = (row: string[] | undefined, i: number | undefined): string =>
  i === undefined || !row ? '' : (row[i] ?? '').trim()
