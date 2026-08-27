import { useMemo, useState } from 'react'
import type { Txn } from '../types'
import type { LookupOutcome } from '../categorize/online'
import { scrubForLookup } from '../categorize/online'
import { ALL_CATEGORIES } from '../categorize/categories'
import { derivePattern, patternMatches, runToPattern, significantTokens } from '../categorize/pattern'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import { Button } from './ui'
import s from './uncategorized.module.scss'

export interface UnknownMerchant { key: string; name: string; amount: number; count: number }

interface Applied {
  ruleId: string
  pattern: string
  phrase: string
  category: string
  name: string
  covered: number
  amount: number
  narrowed: boolean
}

/**
 * The leftovers, and the one place to settle them.
 *
 * Setting a category here does not tag a row, it writes a rule — and the rule
 * is built from what this merchant has in common with the others still
 * waiting, so filing "ELEVEN FORT MYERS" under Auto & Gas files "ELEVEN
 * ORLANDO" with it. What the rule reached is shown immediately, because a
 * correction that silently changes twelve other rows is worse than no
 * correction at all.
 */
export function Uncategorized({
  rows, txns, log, busy, cached, onApply, onUndo, onRun, onCancel, onClear, onInspect,
}: {
  rows: UnknownMerchant[]
  txns: Txn[]
  log: LookupOutcome[]
  busy: boolean
  cached: number
  onApply: (pattern: string, category: string) => string
  onUndo: (ruleId: string) => void
  onRun: (names: { key: string; name: string }[]) => void
  onCancel: () => void
  onClear: () => void
  onInspect: (query: string) => void
}) {
  const [applied, setApplied] = useState<Applied[]>([])
  const [consented, setConsented] = useState(false)

  const names = useMemo(() => rows.map((r) => r.name), [rows])
  const byQuery = useMemo(
    () => new Map(log.map((l) => [l.query, l])),
    [log],
  )

  const coverage = (pattern: string): { covered: number; amount: number } => {
    const hits = txns.filter((t) => patternMatches(pattern, `${t.description} ${t.merchant}`))
    return {
      covered: hits.length,
      amount: hits.reduce((sum, t) => sum + Math.abs(t.amount), 0),
    }
  }

  const apply = (row: UnknownMerchant, category: string, narrow: boolean) => {
    const suggestion = narrow
      ? { pattern: exactPattern(row.name), phrase: significantTokens(row.name).join(' ') || row.name }
      : derivePattern(row.name, names)
    const { covered, amount } = coverage(suggestion.pattern)
    const ruleId = onApply(suggestion.pattern, category)
    setApplied((prev) => [
      {
        ruleId,
        pattern: suggestion.pattern,
        phrase: suggestion.phrase,
        category,
        name: row.name,
        covered,
        amount,
        narrowed: narrow,
      },
      ...prev,
    ])
  }

  const undo = (a: Applied) => {
    onUndo(a.ruleId)
    setApplied((prev) => prev.filter((x) => x.ruleId !== a.ruleId))
  }

  const narrow = (a: Applied) => {
    onUndo(a.ruleId)
    const pattern = exactPattern(a.name)
    const { covered, amount } = coverage(pattern)
    const ruleId = onApply(pattern, a.category)
    setApplied((prev) =>
      prev.map((x) =>
        x.ruleId === a.ruleId
          ? { ...x, ruleId, pattern, phrase: a.name, covered, amount, narrowed: true }
          : x,
      ),
    )
  }

  const queries = rows.slice(0, 40)
    .map((u) => ({ ...u, query: scrubForLookup(u.name) }))
    .filter((u) => u.query)

  const unresolved = rows.reduce((sum, u) => sum + u.amount, 0)

  return (
    <div className={s.wrap}>
      {applied.length > 0 && (
        <ul className={s.applied}>
          {applied.map((a) => (
            <li key={a.ruleId} className={s.appliedRow}>
              <span className={s.appliedBody}>
                <code className={s.code}>{a.phrase}</code> → <strong>{a.category}</strong>
                <span className={s.appliedMeta}>
                  {a.covered} transaction{a.covered === 1 ? '' : 's'} · {fmtUSD0(a.amount)}
                  {a.narrowed ? ' · this merchant only' : ''}
                </span>
              </span>
              <span className={s.appliedActions}>
                <Button variant="ghost" onClick={() => onInspect(a.phrase)}>See them</Button>
                {!a.narrowed && (
                  <Button variant="ghost" onClick={() => narrow(a)}>Too broad</Button>
                )}
                <Button variant="ghost" onClick={() => undo(a)}>Undo</Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {rows.length === 0 ? (
        <p className={s.done}>
          Everything is categorised.
          {cached > 0 && ` ${cached} merchant${cached === 1 ? '' : 's'} looked up earlier are remembered in this browser.`}
        </p>
      ) : (
        <>
          <p className={s.lede}>
            <strong>{rows.length} merchant{rows.length === 1 ? '' : 's'}</strong> worth{' '}
            <strong>{fmtUSD0(unresolved)}</strong> have no category yet. They are still
            counted in every total — pick a category and it becomes a rule that covers
            the rest of the chain too.
          </p>

          <div className={s.scroll}>
            <table className={s.table}>
              <caption className="visually-hidden">Merchants without a category</caption>
              <thead>
                <tr>
                  <th scope="col">Merchant</th>
                  <th scope="col" className={s.num}>Rows</th>
                  <th scope="col" className={s.num}>Amount</th>
                  <th scope="col">Would also cover</th>
                  <th scope="col">Looked up</th>
                  <th scope="col">Category</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const suggestion = derivePattern(row.name, names)
                  const outcome = byQuery.get(scrubForLookup(row.name))
                  return (
                    <tr key={row.key}>
                      <th scope="row" className={s.merchant}>
                        <button type="button" className={s.link} onClick={() => onInspect(row.name)}>
                          {row.name}
                        </button>
                      </th>
                      <td className={s.num}>{row.count}</td>
                      <td className={s.num}>{fmtUSD(row.amount)}</td>
                      <td className={s.also}>
                        {suggestion.alsoMatches.length === 0 ? (
                          <span className={s.muted}>this one only</span>
                        ) : (
                          <span title={suggestion.alsoMatches.join('\n')}>
                            <code className={s.code}>{suggestion.phrase}</code>
                            {' '}+{suggestion.alsoMatches.length} more
                          </span>
                        )}
                      </td>
                      <td className={s.lookup}>
                        {outcome
                          ? outcome.category ?? <span className={s.muted}>no match</span>
                          : <span className={s.muted}>—</span>}
                      </td>
                      <td>
                        <select
                          className={s.select}
                          defaultValue=""
                          aria-label={`Category for ${row.name}`}
                          onChange={(e) => {
                            if (!e.target.value) return
                            apply(row, e.target.value, false)
                            e.target.value = ''
                          }}
                        >
                          <option value="">Choose…</option>
                          {outcome?.category && (
                            <option value={outcome.category}>{outcome.category} (suggested)</option>
                          )}
                          {ALL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <details className={s.details}>
            <summary className={s.summary}>
              Or look them up online — {queries.length} merchant{queries.length === 1 ? '' : 's'}
            </summary>
            <div className={s.lookupPanel}>
              <p className={s.privacy}>
                <strong>What gets sent:</strong> a plain merchant name, and nothing else.
                No amounts, no dates, no account or card numbers, no reference numbers,
                no name of yours — digits are stripped before the request is built, and a
                query containing any is refused. Requests go to Wikidata and Wikipedia
                only, anonymously, without cookies or a referrer. This is the only
                feature in the app that touches the network.
              </p>
              <ul className={s.queryList}>
                {queries.map((q) => (
                  <li key={q.key}>
                    <code className={s.code}>{q.query}</code>
                    <span className={s.muted}> from “{q.name}”</span>
                  </li>
                ))}
              </ul>
              <label className={s.confirmRow}>
                <input
                  type="checkbox"
                  checked={consented}
                  onChange={(e) => setConsented(e.target.checked)}
                />
                <span>I understand these merchant names will be sent to Wikidata and Wikipedia.</span>
              </label>
              <div className={s.actions}>
                <Button
                  variant="primary"
                  disabled={!consented || busy || queries.length === 0}
                  onClick={() => onRun(queries.map(({ key, name }) => ({ key, name })))}
                >
                  {busy
                    ? `Looking up… ${log.length}/${queries.length}`
                    : `Look up ${queries.length} merchant${queries.length === 1 ? '' : 's'}`}
                </Button>
                {busy && <Button onClick={onCancel}>Stop</Button>}
                {cached > 0 && !busy && (
                  <Button onClick={onClear}>Forget {cached} looked-up merchant{cached === 1 ? '' : 's'}</Button>
                )}
              </div>

            </div>
          </details>
        </>
      )}

      {log.length > 0 && (
        <div className={s.scroll}>
          <table className={s.table}>
            <caption className={s.logCaption}>What the lookup came back with</caption>
            <thead>
              <tr>
                <th scope="col">Sent</th>
                <th scope="col">Category</th>
                <th scope="col">Because</th>
              </tr>
            </thead>
            <tbody>
              {log.map((r, i) => (
                <tr key={`${r.query}-${i}`}>
                  <td><code className={s.code}>{r.query}</code></td>
                  <td className={s.merchant}>
                    {r.category ?? <span className={s.muted}>no match</span>}
                  </td>
                  <td className={s.also}>{r.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** A rule that matches this descriptor and nothing broader. */
const exactPattern = (name: string): string => {
  const tokens = significantTokens(name)
  return tokens.length > 0 ? runToPattern(tokens) : name.trim()
}
