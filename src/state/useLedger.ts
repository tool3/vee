import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Account, Flow, ParseResult, Rule, Txn } from '../types'
import { BUILTIN_RULES } from '../categorize/rules'
import { merchantKey, recategorize, type LookupCache } from '../categorize/engine'
import { lookupBatch, type LookupOutcome } from '../categorize/online'
import { analyze, type Analysis } from '../analytics/aggregate'
import { pairInternalMovement } from '../analytics/pairing'
import { reconcile, type Reconciliation } from '../analytics/reconcile'
import { summarize, type MonthSummary } from '../analytics/summary'
import { findRecurring, type Recurring } from '../analytics/recurring'
import { monthBounds, previousMonth } from '../lib/dates'
import { classifyResult, mergeTxns, parseFile } from '../parsers'
import type { DuplicateNote } from '../parsers'
import type { RatioBasis } from '../analytics/aggregate'
import { KEYS, clearAll, load, save } from './storage'

export interface FileRecord {
  name: string
  format: string
  added: number
  duplicates: number
  warnings: ParseResult['warnings']
  reconcile?: ParseResult['reconcile']
  /** Every row this file contributed that was already in the ledger. */
  notes: DuplicateNote[]
}

export interface Filters {
  from: string
  to: string
  accountIds: string[]
  categories: string[]
  query: string
}

/** A manual correction, keyed by txn id so it survives a re-import. */
interface Override { category?: string; flow?: Flow }

const EMPTY_FILTERS: Filters = { from: '', to: '', accountIds: [], categories: [], query: '' }

export function useLedger() {
  const [customRules, setCustomRules] = useState<Rule[]>(() => load<Rule[]>(KEYS.rules, []))
  const [disabledBuiltins, setDisabledBuiltins] = useState<string[]>(() =>
    load<string[]>(KEYS.disabledBuiltins, []))
  const [accounts, setAccounts] = useState<Account[]>(() => load<Account[]>(KEYS.accounts, []))
  const [overrides, setOverrides] = useState<Record<string, Override>>(() =>
    load<Record<string, Override>>(KEYS.overrides, {}))
  const [employers, setEmployers] = useState<string[]>(() => load<string[]>(KEYS.employers, []))
  /** Merchant key -> category, from the optional online lookup. Cached so a
   *  name is only ever looked up once, however many rows it appears on. */
  const [lookups, setLookups] = useState<LookupCache>(() => load<LookupCache>(KEYS.lookups, {}))
  const [lookupLog, setLookupLog] = useState<LookupOutcome[]>([])
  const [lookupBusy, setLookupBusy] = useState(false)
  const lookupAbort = useRef<AbortController | null>(null)
  const [ratioBasis, setRatioBasis] = useState<RatioBasis>(() =>
    load<RatioBasis>(KEYS.ratioBasis, 'income'))
  const [persistLedger, setPersistLedger] = useState<boolean>(() =>
    load<boolean>(KEYS.persistLedger, false))
  const [rawTxns, setRawTxns] = useState<Txn[]>(() =>
    load<boolean>(KEYS.persistLedger, false) ? load<Txn[]>(KEYS.ledger, []) : [])
  const [files, setFiles] = useState<FileRecord[]>([])
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [busy, setBusy] = useState(false)

  // ---- rules ------------------------------------------------------------
  const rules = useMemo<Rule[]>(() => {
    const disabled = new Set(disabledBuiltins)
    /**
     * An employer name becomes a rule, which is why naming one is enough to
     * turn every deposit from them into identified salary. Employer rules go
     * FIRST so a company whose name collides with a merchant pattern
     * ("Apple", "Target") is still read as pay when the money came in. The
     * income guard in the engine keeps a payment TO that name as spending.
     */
    const employerRules: Rule[] = employers
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name, i) => ({
        id: `employer-${i}`,
        pattern: name,
        category: 'Income',
        flow: 'income' as const,
        tag: 'salary' as const,
        enabled: true,
        builtin: false,
        employer: true,
      }))

    return [
      ...employerRules,
      ...customRules,
      ...BUILTIN_RULES.map((r) => (disabled.has(r.id) ? { ...r, enabled: false } : r)),
    ]
  }, [employers, customRules, disabledBuiltins])

  useEffect(() => { save(KEYS.rules, customRules) }, [customRules])
  useEffect(() => { save(KEYS.disabledBuiltins, disabledBuiltins) }, [disabledBuiltins])
  useEffect(() => { save(KEYS.accounts, accounts) }, [accounts])
  useEffect(() => { save(KEYS.overrides, overrides) }, [overrides])
  useEffect(() => { save(KEYS.employers, employers) }, [employers])
  useEffect(() => { save(KEYS.lookups, lookups) }, [lookups])
  useEffect(() => { save(KEYS.ratioBasis, ratioBasis) }, [ratioBasis])
  useEffect(() => { save(KEYS.persistLedger, persistLedger) }, [persistLedger])
  useEffect(() => {
    if (persistLedger) save(KEYS.ledger, rawTxns)
  }, [persistLedger, rawTxns])

  // ---- the ledger, with rules and manual overrides applied ---------------
  // Pairing runs LAST so a hand-set flow can anchor its own counterpart.
  const ledger = useMemo(() => {
    const classified = recategorize(rawTxns, accounts, rules, lookups)
    const corrected = classified.map((t) => {
      const o = overrides[t.id]
      if (!o) return t
      return {
        ...t,
        ...(o.category ? { category: o.category, categorySource: 'manual' as const } : {}),
        ...(o.flow ? { flow: o.flow, flowSource: 'manual' as const } : {}),
      }
    })
    return pairInternalMovement(corrected, accounts)
  }, [rawTxns, accounts, rules, overrides, lookups])

  const txns = ledger.txns

  // ---- filtering --------------------------------------------------------
  const filtered = useMemo<Txn[]>(() => {
    const q = filters.query.trim().toLowerCase()
    const accountSet = new Set(filters.accountIds)
    const catSet = new Set(filters.categories)
    return txns.filter((t) => {
      if (filters.from && t.date < filters.from) return false
      if (filters.to && t.date > filters.to) return false
      if (accountSet.size && !accountSet.has(t.accountId)) return false
      if (catSet.size && !catSet.has(t.category)) return false
      if (q && !`${t.description} ${t.merchant} ${t.category}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [txns, filters])

  const analysis: Analysis = useMemo(() => analyze(filtered, accounts), [filtered, accounts])
  /** Unfiltered, so the header can show what the full import contains. */
  const fullAnalysis: Analysis = useMemo(() => analyze(txns, accounts), [txns, accounts])
  const reconciliation: Reconciliation = useMemo(
    () => reconcile(filtered, accounts), [filtered, accounts])

  // ---- the month in focus -----------------------------------------------
  // The base case is one checking statement and one card statement, which is
  // one month. So a month is always in focus, and the filter range is how it
  // is expressed - that way the summary and every other view agree.
  const monthKeys = useMemo(
    () => [...new Set(txns.map((t) => t.date.slice(0, 7)))].sort(),
    [txns],
  )

  const activeMonth =
    filters.from && filters.to && filters.from.slice(0, 7) === filters.to.slice(0, 7)
      ? filters.from.slice(0, 7)
      : null

  const selectMonth = useCallback((key: string | null) => {
    setFilters((f) => (key ? { ...f, ...monthBounds(key) } : { ...f, from: '', to: '' }))
  }, [])

  /**
   * Land on a month rather than on everything at once. The month carrying the
   * most rows is the one the import was actually about - with a single pair of
   * statements it is the only real candidate, and the clipped tail of the
   * period is not.
   */
  const settled = useRef(false)
  useEffect(() => {
    if (settled.current || monthKeys.length === 0) return
    settled.current = true
    const counts = txns.reduce(
      (acc, t) => acc.set(t.date.slice(0, 7), (acc.get(t.date.slice(0, 7)) ?? 0) + 1),
      new Map<string, number>(),
    )
    const best = [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1),
    )[0]
    if (best) selectMonth(best[0])
  }, [monthKeys, txns, selectMonth])

  const summary: MonthSummary = useMemo(() => {
    const prevKey = activeMonth ? previousMonth(activeMonth) : null
    const prev = prevKey ? txns.filter((t) => t.date.slice(0, 7) === prevKey) : []
    return summarize(filtered, activeMonth, prev)
  }, [filtered, activeMonth, txns])

  /** Rhythms are found across the whole import, never inside one month. */
  const recurring: Recurring[] = useMemo(() => findRecurring(txns), [txns])

  // ---- import -----------------------------------------------------------
  // Merges run against a ref mirror of the ledger rather than inside a state
  // updater, so a multi-file drop dedupes across the whole batch and the
  // per-file added/duplicate counts are exact.
  const txnsRef = useRef<Txn[]>(rawTxns)
  useEffect(() => { txnsRef.current = rawTxns }, [rawTxns])

  const importFiles = useCallback(async (fileList: File[]) => {
    setBusy(true)
    try {
      let current = txnsRef.current
      const discovered: Account[] = []
      const records: FileRecord[] = []

      for (const file of fileList) {
        const results = await parseFile(file)
        for (const raw of results) {
          const result = classifyResult(raw, rules)
          discovered.push(...result.accounts)
          const m = mergeTxns(current, result.txns)
          current = m.merged
          records.push({
            name: result.sourceFile,
            format: result.format,
            added: m.added,
            duplicates: m.duplicates,
            warnings: result.warnings,
            notes: m.notes,
            ...(result.reconcile ? { reconcile: result.reconcile } : {}),
          })
        }
      }

      txnsRef.current = current
      setRawTxns(current)
      setAccounts((prev) => {
        const next = [...prev]
        for (const a of discovered) {
          if (!next.some((x) => x.id === a.id)) next.push(a)
        }
        return next
      })
      const names = new Set(records.map((r) => r.name))
      setFiles((prev) => [...prev.filter((f) => !names.has(f.name)), ...records])
    } finally {
      setBusy(false)
    }
  }, [rules])

  // ---- mutations --------------------------------------------------------
  const setCategory = useCallback((id: string, category: string) => {
    setOverrides((prev) => ({ ...prev, [id]: { ...prev[id], category } }))
  }, [])

  const setFlow = useCallback((id: string, flow: Flow) => {
    setOverrides((prev) => ({ ...prev, [id]: { ...prev[id], flow } }))
  }, [])

  /** Accept a suspected internal movement: both legs stop counting at once. */
  const setFlowFor = useCallback((ids: string[], flow: Flow) => {
    setOverrides((prev) => ({
      ...prev,
      ...Object.fromEntries(ids.map((id) => [id, { ...prev[id], flow }])),
    }))
  }, [])

  const addRule = useCallback((pattern: string, category: string, flow?: Flow): string => {
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    setCustomRules((prev) => [
      { id, pattern, category, ...(flow ? { flow } : {}), enabled: true, builtin: false },
      ...prev,
    ])
    return id
  }, [])

  const removeRule = useCallback((id: string) => {
    setCustomRules((prev) => prev.filter((r) => r.id !== id))
  }, [])

  const toggleBuiltin = useCallback((id: string) => {
    setDisabledBuiltins((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  }, [])

  const renameAccount = useCallback((id: string, patch: Partial<Account>) => {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  }, [])

  /**
   * Fold one account into another. Needed because month-by-month exports from
   * the same external card can arrive under names that do not normalise to the
   * same stem - without this they would show up as separate sources.
   */
  const mergeAccounts = useCallback((fromId: string, intoId: string) => {
    if (fromId === intoId) return
    setRawTxns((prev) => {
      const moved = prev.map((t) => (t.accountId === fromId ? { ...t, accountId: intoId } : t))
      // Re-merging can create exact duplicates; drop them.
      const seen = new Set<string>()
      const out = []
      for (const t of moved) {
        const key = `${t.accountId}|${t.date}|${t.description}|${t.amount.toFixed(2)}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push(t)
      }
      txnsRef.current = out
      return out
    })
    setAccounts((prev) => prev.filter((a) => a.id !== fromId))
  }, [])

  /**
   * Merchants that nothing offline could place, deduplicated by name and
   * ordered by how much money is riding on them - so a single button press
   * resolves the rows that actually matter.
   */
  const unknownMerchants = useMemo(() => {
    const byKey = new Map<string, { key: string; name: string; amount: number; count: number }>()
    for (const t of txns) {
      if (t.category !== 'Uncategorized') continue
      if (t.flow !== 'spend' && t.flow !== 'refund') continue
      const key = merchantKey(t.merchant, t.description)
      if (!key) continue
      const entry = byKey.get(key) ?? { key, name: t.merchant || t.description, amount: 0, count: 0 }
      entry.amount += Math.abs(t.amount)
      entry.count += 1
      byKey.set(key, entry)
    }
    return [...byKey.values()].sort((a, b) => b.amount - a.amount)
  }, [txns])

  const runLookup = useCallback(async (names: { key: string; name: string }[], base?: string) => {
    if (names.length === 0) return
    const ctl = new AbortController()
    lookupAbort.current = ctl
    setLookupBusy(true)
    setLookupLog([])
    try {
      await lookupBatch(
        names.map((n) => n.name),
        (outcome, i) => {
          setLookupLog((prev) => [...prev, outcome])
          const key = names[i]?.key
          if (key && outcome.category) {
            setLookups((prev) => ({ ...prev, [key]: outcome.category! }))
          }
        },
        { signal: ctl.signal, ...(base !== undefined ? { base } : {}) },
      )
    } finally {
      setLookupBusy(false)
      lookupAbort.current = null
    }
  }, [])

  const cancelLookup = useCallback(() => { lookupAbort.current?.abort() }, [])

  const clearLookups = useCallback(() => { setLookups({}); setLookupLog([]) }, [])

  const addEmployer = useCallback((name: string) => {
    const clean = name.trim()
    if (!clean) return
    setEmployers((prev) =>
      prev.some((x) => x.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean])
  }, [])

  const removeEmployer = useCallback((name: string) => {
    setEmployers((prev) => prev.filter((x) => x !== name))
  }, [])

  const reset = useCallback(() => {
    settled.current = false
    setRawTxns([])
    setFiles([])
    setFilters(EMPTY_FILTERS)
    setOverrides({})
  }, [])

  const forgetEverything = useCallback(() => {
    settled.current = false
    clearAll()
    setRawTxns([]); setFiles([]); setFilters(EMPTY_FILTERS); setOverrides({})
    setCustomRules([]); setDisabledBuiltins([]); setAccounts([]); setPersistLedger(false)
    setEmployers([]); setRatioBasis('income'); setLookups({}); setLookupLog([])
  }, [])

  return {
    txns, filtered, accounts, rules, customRules, files, filters, analysis, fullAnalysis,
    pairs: ledger.pairs, suspects: ledger.suspects, reconciliation,
    summary, recurring, monthKeys, activeMonth, selectMonth,
    busy, persistLedger, overrides, employers, ratioBasis,
    lookups, lookupLog, lookupBusy, unknownMerchants,
    importFiles, setFilters, setCategory, setFlow, setFlowFor, addRule, removeRule, toggleBuiltin,
    renameAccount, mergeAccounts, reset, forgetEverything, setPersistLedger,
    addEmployer, removeEmployer, setRatioBasis,
    runLookup, cancelLookup, clearLookups,
  }
}
