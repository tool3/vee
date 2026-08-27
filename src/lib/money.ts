/** Parse a statement amount. Handles $, commas, parens-negative, trailing sign. */
export function parseAmount(raw: string | number | undefined | null): number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null

  let s = raw.trim()
  if (!s) return null

  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  if (s.endsWith('-')) {
    negative = true
    s = s.slice(0, -1)
  }
  s = s.replace(/[$ \s,]/g, '')
  if (s.startsWith('-')) {
    negative = true
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }
  if (!/^\d*\.?\d+$/.test(s)) return null

  const n = Number.parseFloat(s)
  if (!Number.isFinite(n)) return null
  return negative ? -n : n
}

/** Round to cents so float noise never shows up in a total. */
export const cents = (n: number): number => Math.round(n * 100) / 100

const usd0 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const usd2 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export const fmtUSD = (n: number): string => usd2.format(n)
export const fmtUSD0 = (n: number): string => usd0.format(n)

/** Compact form for stat tiles: $1,284 / $12.9K / $4.2M */
export function fmtCompact(n: number): string {
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000) return `${sign}$${(abs / 1000).toFixed(1)}K`
  return usd0.format(n)
}

export const fmtPct = (n: number, digits = 0): string =>
  `${(n * 100).toFixed(digits)}%`
