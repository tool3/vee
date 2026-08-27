/**
 * Persistence is deliberately split:
 *   - settings (rules, account labels, theme)  -> saved by default, not sensitive
 *   - the ledger itself                        -> OFF by default, opt-in
 *
 * Nothing is ever sent anywhere; localStorage is per-origin and per-browser.
 * Every access is guarded because storage throws in private windows and when a
 * browser is set to block site data.
 */
const PREFIX = 'vee:'
/** What the app was called before. Read once, so a rename loses nothing. */
const LEGACY_PREFIX = 'expense-lens:'

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key) ?? localStorage.getItem(LEGACY_PREFIX + key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Quota, private mode, or blocked site data. Not fatal - the app just
    // forgets between reloads.
  }
}

export function remove(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch { /* ignore */ }
}

export function clearAll(): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX) || k?.startsWith(LEGACY_PREFIX)) keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch { /* ignore */ }
}

export const KEYS = {
  rules: 'custom-rules',
  disabledBuiltins: 'disabled-builtins',
  accounts: 'accounts',
  overrides: 'overrides',
  employers: 'employers',
  lookups: 'merchant-lookups',
  ratioBasis: 'ratio-basis',
  persistLedger: 'persist-ledger',
  ledger: 'ledger',
  theme: 'theme',
} as const
