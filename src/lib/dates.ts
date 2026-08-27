/**
 * Statement dates come in MM/DD/YYYY, MM/DD/YY, MM/DD (no year), YYYY-MM-DD,
 * and as Excel serial numbers. Everything normalises to ISO yyyy-mm-dd.
 */
const pad = (n: number): string => String(n).padStart(2, '0')

export function toISO(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`
}

/**
 * @param hintYear used when the string carries no year (BoA card statements
 *        print "MM/DD"); pass the statement period's year.
 */
export function parseDate(raw: string | number | undefined | null, hintYear?: number): string | null {
  if (raw === null || raw === undefined) return null

  // Excel serial date (days since 1899-12-30).
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 1 || raw > 60000) return null
    const ms = Math.round((raw - 25569) * 86400 * 1000)
    const dt = new Date(ms)
    return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
  }

  const s = raw.trim()
  if (!s) return null

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (m) return toISO(+m[1]!, +m[2]!, +m[3]!)

  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(s)
  if (m) return toISO(+m[3]!, +m[1]!, +m[2]!)

  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2})(?!\d)/.exec(s)
  if (m) {
    const yy = +m[3]!
    return toISO(yy >= 70 ? 1900 + yy : 2000 + yy, +m[1]!, +m[2]!)
  }

  // MM/DD with no year.
  m = /^(\d{1,2})[/-](\d{1,2})$/.exec(s)
  if (m && hintYear) return toISO(hintYear, +m[1]!, +m[2]!)

  // A bare number reaching us as a string is an Excel serial date that lost its
  // type on the way through the sheet reader. Only accept the plausible range
  // (1954-2064) so a stray amount can never be read as a date.
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const n = Number.parseFloat(s)
    if (n >= 20000 && n <= 60000) return parseDate(n)
    return null
  }

  // "Jan 5, 2026" / "5 Jan 2026" - require a letter so numeric junk cannot
  // fall through to Date.parse and become a nonsense year.
  if (/[A-Za-z]{3}/.test(s)) {
    const parsed = Date.parse(s)
    if (!Number.isNaN(parsed)) {
      const dt = new Date(parsed)
      return toISO(dt.getFullYear(), dt.getMonth() + 1, dt.getDate())
    }
  }
  return null
}

export const monthKey = (iso: string): string => iso.slice(0, 7)

export function monthLabel(key: string): string {
  const [y, m] = key.split('-')
  if (!y || !m) return key
  const names = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${names[+m - 1] ?? m} ${y.slice(2)}`
}

/** Inclusive list of month keys spanning two ISO dates. */
export function monthRange(fromISO: string, toISOStr: string): string[] {
  const out: string[] = []
  let y = +fromISO.slice(0, 4)
  let m = +fromISO.slice(5, 7)
  const endY = +toISOStr.slice(0, 4)
  const endM = +toISOStr.slice(5, 7)
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${pad(m)}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

/** The month before this one, as a key. */
export function previousMonth(key: string): string {
  const y = +key.slice(0, 4)
  const m = +key.slice(5, 7)
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
}

/** First and last calendar day of a month, as ISO dates. */
export function monthBounds(key: string): { from: string; to: string } {
  const last = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate()
  return { from: `${key}-01`, to: `${key}-${pad(last)}` }
}

/** "August 2026", for a heading someone reads rather than scans. */
export function monthTitle(key: string): string {
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  return `${names[+key.slice(5, 7) - 1] ?? key} ${key.slice(0, 4)}`
}
