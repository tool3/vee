import type { Table } from './table'

/**
 * Excel path. SheetJS is dynamically imported so it stays out of the entry
 * chunk - most people will only ever drop CSVs and PDFs.
 */
export async function readWorkbook(file: File, sourceFile: string): Promise<Table[]> {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true })
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name]
    if (!ws) return { rows: [], sourceFile }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: true,
    })
    return {
      rows: rows.map((r) => (Array.isArray(r) ? r : [r]).map((c) =>
        c === null || c === undefined ? '' : String(c))),
      sourceFile: wb.SheetNames.length > 1 ? `${sourceFile} · ${name}` : sourceFile,
    }
  })
}
