import { useState } from 'react'
import type { Account, Flow, Rule } from '../types'
import type { FileRecord } from '../state/useLedger'
import { ALL_CATEGORIES } from '../categorize/categories'
import { fmtUSD } from '../lib/money'
import { Button, Empty } from './ui'
import s from './panels.module.scss'

/* ---------------------------------------------------------------------- */
export function FilesPanel({ files }: { files: FileRecord[] }) {
  if (files.length === 0) return <Empty>No files imported yet.</Empty>

  return (
    <div className={s.fileList}>
      {files.map((f) => (
        <div key={f.name} className={s.file}>
          <div className={s.fileHead}>
            <span className={s.fileName}>{f.name}</span>
            <span className={s.fileMeta}>
              {f.format} · {f.added} added
              {f.duplicates > 0 && ` · ${f.duplicates} duplicate${f.duplicates === 1 ? '' : 's'} skipped`}
            </span>
          </div>

          {f.warnings.slice(0, 6).map((w, i) => (
            <p
              key={i}
              className={`${s.msg} ${w.level === 'error' ? s.msgError : w.level === 'warn' ? s.msgWarn : s.msgInfo}`}
            >
              <span className={s.dot} aria-hidden="true" />
              <span>{w.message}</span>
            </p>
          ))}
          {f.warnings.length > 6 && (
            <p className={`${s.msg} ${s.msgInfo}`}>
              <span className={s.dot} aria-hidden="true" />
              <span>…and {f.warnings.length - 6} more skipped rows.</span>
            </p>
          )}

          {f.reconcile && f.reconcile.length > 0 && (
            <div className={s.recon}>
              <span className={s.reconLabel}>Check</span>
              <span className={s.reconLabel}>Statement says</span>
              <span className={s.reconLabel}>We read</span>
              <span className={s.reconLabel}>Difference</span>
              {f.reconcile.map((r) => {
                const diff = Math.round((r.parsed - r.stated) * 100) / 100
                const ok = Math.abs(diff) < 0.02
                return (
                  <div key={r.label} style={{ display: 'contents' }}>
                    <span className={s.reconLabel}>{r.label}</span>
                    <span>{fmtUSD(r.stated)}</span>
                    <span>{fmtUSD(r.parsed)}</span>
                    <span className={ok ? s.reconOk : s.reconBad}>
                      {ok ? 'matches' : `${diff > 0 ? '+' : ''}${fmtUSD(diff)}`}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/* ---------------------------------------------------------------------- */
export function AccountsPanel({
  accounts, colorFor, onChange, onMerge,
}: {
  accounts: Account[]
  colorFor: (id: string) => string
  onChange: (id: string, patch: Partial<Account>) => void
  onMerge: (fromId: string, intoId: string) => void
}) {
  if (accounts.length === 0) return <Empty>Accounts appear once you import a statement.</Empty>

  return (
    <div>
      {accounts.map((a) => (
        <div key={a.id} className={s.accountRow}>
          <span
            style={{ width: 10, height: 10, borderRadius: 3, background: colorFor(a.id), flex: 'none' }}
            aria-hidden="true"
          />
          <input
            className={s.accountInput}
            value={a.label}
            aria-label={`Name for ${a.institution} account`}
            onChange={(e) => onChange(a.id, { label: e.target.value })}
          />
          <select
            className={s.accountSelect}
            value={a.kind}
            aria-label={`Account type for ${a.label}`}
            onChange={(e) => onChange(a.id, { kind: e.target.value as Account['kind'] })}
          >
            <option value="checking">Checking</option>
            <option value="savings">Savings</option>
            <option value="credit">Credit card</option>
          </select>
          {accounts.length > 1 && (
            <select
              className={s.accountSelect}
              value=""
              aria-label={`Merge ${a.label} into another account`}
              onChange={(e) => { if (e.target.value) onMerge(a.id, e.target.value) }}
            >
              <option value="">Merge into…</option>
              {accounts.filter((x) => x.id !== a.id).map((x) => (
                <option key={x.id} value={x.id}>{x.label}</option>
              ))}
            </select>
          )}
        </div>
      ))}
      <p className={s.callout}>
        Rename these to match your real accounts — the names carry through to every
        chart, the crosstab and the monthly table. Set the type correctly too: money
        coming into a <em>credit</em> account is treated as a refund, while money into
        <em> checking</em> is treated as income. If monthly exports from one card landed
        as separate accounts, merge them here.
      </p>
    </div>
  )
}

/* ---------------------------------------------------------------------- */
export function RulesPanel({
  customRules, seed, onAdd, onRemove,
}: {
  customRules: Rule[]
  seed: { pattern: string; category: string } | null
  onAdd: (pattern: string, category: string, flow?: Flow) => void
  onRemove: (id: string) => void
}) {
  const [pattern, setPattern] = useState(seed?.pattern ?? '')
  const [category, setCategory] = useState(seed?.category ?? 'Groceries')
  const [flow, setFlow] = useState<'' | Flow>('')

  // Re-seed when the user clicks "Rule" on a transaction.
  const [lastSeed, setLastSeed] = useState(seed)
  if (seed !== lastSeed) {
    setLastSeed(seed)
    if (seed) { setPattern(seed.pattern); setCategory(seed.category) }
  }

  return (
    <div>
      <form
        className={s.ruleForm}
        onSubmit={(e) => {
          e.preventDefault()
          if (!pattern.trim()) return
          onAdd(pattern.trim(), category, flow || undefined)
          setPattern('')
        }}
      >
        <label className={s.field}>
          <span className={s.fieldLabel}>Merchant contains</span>
          <input
            className={s.fieldWide}
            value={pattern}
            placeholder="e.g. blue bottle"
            onChange={(e) => setPattern(e.target.value)}
          />
        </label>
        <label className={s.field}>
          <span className={s.fieldLabel}>Category</span>
          <select className={s.fieldInput} value={category} onChange={(e) => setCategory(e.target.value)}>
            {ALL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className={s.field}>
          <span className={s.fieldLabel}>Counts as</span>
          <select className={s.fieldInput} value={flow} onChange={(e) => setFlow(e.target.value as Flow | '')}>
            <option value="">Auto (by sign)</option>
            <option value="spend">Spend</option>
            <option value="income">Income</option>
            <option value="transfer">Transfer — excluded</option>
            <option value="card_payment">Card payment — excluded</option>
            <option value="refund">Refund</option>
          </select>
        </label>
        <Button type="submit" variant="primary">Add rule</Button>
      </form>

      <p className={s.callout}>
        Plain text matches anywhere in the description, case-insensitively. Wrap it in
        slashes for a regular expression — <code>/^AMZN\s+MKTP/i</code>. Your rules are
        checked before the built-in ones, so adding one always wins.
      </p>

      {customRules.length > 0 && (
        <div className={s.ruleList} style={{ marginTop: 16 }}>
          {customRules.map((r) => (
            <div key={r.id} className={s.rule}>
              <span className={s.rulePattern}>{r.pattern}</span>
              <span className={s.ruleCat}>→ {r.category}</span>
              {r.flow && <span className={s.fileMeta}>({r.flow.replace('_', ' ')})</span>}
              <Button variant="ghost" onClick={() => onRemove(r.id)} title="Delete this rule">✕</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------------- */
export function PrivacyPanel({
  persistLedger, onPersistChange, onReset, onForget, txnCount,
}: {
  persistLedger: boolean
  onPersistChange: (v: boolean) => void
  onReset: () => void
  onForget: () => void
  txnCount: number
}) {
  return (
    <div className={s.privacy}>
      <p>
        <strong>Nothing you drop into Vee leaves this browser tab.</strong> Every file is
        parsed by JavaScript running on this page — there is no server, no API call and
        no analytics. The deployed build sends a Content-Security-Policy of
        <code> connect-src 'self'</code>, so the page is not permitted to make a network
        request even if a dependency tried.
      </p>
      <ul className={s.privacyList}>
        <li>Reload the page and the ledger is gone unless you opt in below.</li>
        <li>Your rules and account names are kept in this browser's local storage.</li>
        <li>Open the network tab while importing — you will see no requests.</li>
      </ul>

      <div className={s.switchRow}>
        <input
          id="persist"
          type="checkbox"
          checked={persistLedger}
          onChange={(e) => onPersistChange(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <label htmlFor="persist" className={s.switchText}>
          <span className={s.switchTitle}>Remember my transactions in this browser</span>
          <br />
          Off by default. Turning it on writes the ledger to this browser's local storage
          so a reload keeps your data — convenient on your own machine, not advisable on
          a shared one.
        </label>
      </div>

      <div className={s.danger}>
        <Button onClick={onReset} disabled={txnCount === 0}>Clear transactions</Button>
        <Button onClick={onForget}>Forget everything, including rules</Button>
      </div>
    </div>
  )
}
