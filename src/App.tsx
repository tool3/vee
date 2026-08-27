import { useCallback, useMemo, useState } from 'react'
import type { Txn } from './types'
import { useLedger } from './state/useLedger'
import { derivePattern, patternMatches } from './categorize/pattern'
import { fmtPct, fmtUSD, fmtUSD0 } from './lib/money'
import { monthTitle, previousMonth } from './lib/dates'
import { Dropzone } from './components/Dropzone'
import { FilterBar } from './components/FilterBar'
import { CategoryBars, DonutChart, FundingSplit, RankedBars, TrendChart } from './components/charts'
import { Crosstab } from './components/Crosstab'
import { TxnTable } from './components/TxnTable'
import { Uncategorized } from './components/Uncategorized'
import { Reconcile } from './components/Reconcile'
import { IncomeBar } from './components/IncomeBar'
import { SpendCalendar } from './components/SpendCalendar'
import { Runway } from './components/Runway'
import {
  EssentialSplit, MoversPanel, PaidWith, RecurringPanel, TopMerchants,
} from './components/panels.summary'
import { AccountsPanel, FilesPanel, PrivacyPanel, RulesPanel } from './components/panels'
import { SalaryPanel } from './components/salary'
import { MonthTable } from './components/MonthTable'
import { Button, Card, Segmented, Tabs, seriesColor, useTheme } from './components/ui'
import a from './App.module.scss'

type Tab = 'summary' | 'spending' | 'setup'

interface Flash { ruleId: string; phrase: string; category: string; covered: number }

export function App() {
  const L = useLedger()
  const [theme, setTheme] = useTheme()
  const [tab, setTab] = useState<Tab>('summary')
  const [flash, setFlash] = useState<Flash | null>(null)

  const colorFor = useCallback(
    (id: string) => seriesColor(L.accounts.findIndex((x) => x.id === id)),
    [L.accounts],
  )
  const accountLabel = useCallback(
    (id: string) => L.accounts.find((x) => x.id === id)?.label ?? id,
    [L.accounts],
  )

  const hasData = L.txns.length > 0
  const S = L.summary
  const { activeMonth, monthKeys } = L

  const inspect = useCallback((query: string) => {
    L.setFilters({ ...L.filters, query, categories: [] })
    setTab('spending')
  }, [L])

  const byCategory = useCallback((category: string) => {
    L.setFilters({ ...L.filters, categories: [category], query: '' })
    setTab('spending')
  }, [L])

  const allNames = useMemo(
    () => [...new Set(L.txns.map((t) => t.merchant || t.description))],
    [L.txns],
  )

  const applyToAll = useCallback((t: Txn) => {
    const suggestion = derivePattern(t.merchant || t.description, allNames)
    const covered = L.txns.filter((x) =>
      patternMatches(suggestion.pattern, `${x.description} ${x.merchant}`)).length
    const ruleId = L.addRule(suggestion.pattern, t.category)
    setFlash({ ruleId, phrase: suggestion.phrase, category: t.category, covered })
  }, [allNames, L])

  const leftovers = L.unknownMerchants.length
  const hasPrevious = activeMonth !== null && monthKeys.includes(previousMonth(activeMonth))

  if (!hasData) {
    return (
      <div className={a.shell}>
        <Welcome
          onFiles={L.importFiles}
          busy={L.busy}
          theme={theme}
          setTheme={setTheme}
          persistLedger={L.persistLedger}
          onPersistChange={L.setPersistLedger}
          onReset={L.reset}
          onForget={L.forgetEverything}
        />
      </div>
    )
  }

  return (
    <div className={a.shell}>
      <header className={a.header}>
        <Brand />

        <MonthPicker
          months={monthKeys}
          active={activeMonth}
          onSelect={L.selectMonth}
        />

        <div className={a.headerTools}>
          <Segmented
            label="Colour theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Auto' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
          <Button onClick={() => exportCsv(L.filtered, accountLabel)}>Export</Button>
        </div>
      </header>

      <Tabs
        label="Views"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'summary', label: 'Summary' },
          { value: 'spending', label: 'Spending' },
          { value: 'setup', label: 'Setup', ...(leftovers > 0 ? { badge: leftovers, alert: true } : {}) },
        ]}
      />

      {/* ------------------------------------------------------- SUMMARY */}
      {tab === 'summary' && (
        <>
          <section className={a.hero}>
            <p className={a.heroKicker}>
              {activeMonth ? monthTitle(activeMonth) : 'Everything you imported'}
              <span className={a.heroKickerDot}>·</span>
              {L.accounts.length} account{L.accounts.length === 1 ? '' : 's'}
              <span className={a.heroKickerDot}>·</span>
              {S.txnCount} transaction{S.txnCount === 1 ? '' : 's'}
            </p>

            <h1 className={a.heroLine}>
              {S.income <= 0 ? (
                <>You spent <Money value={S.spend} /> this month.</>
              ) : S.kept >= 0 ? (
                <>You kept <Money value={S.kept} tone="good" /> of the <Money value={S.income} /> that came in.</>
              ) : (
                <>You spent <Money value={-S.kept} tone="critical" /> more than came in.</>
              )}
            </h1>

            <IncomeBar
              slices={S.slices}
              income={S.income}
              spend={S.spend}
              kept={S.kept}
              onSelect={byCategory}
            />

            {S.runway.length > 1 && (
              <div className={a.runwaySlot}>
                <span className={a.slotLabel}>What was left, day by day</span>
                <Runway points={S.runway} ranOutOn={S.ranOutOn} />
              </div>
            )}

            {L.accounts.length > 1 && (
              <div className={a.paidWithSlot}>
                <span className={a.paidWithLabel}>Paid with</span>
                <PaidWith
                  accounts={L.analysis.accounts}
                  colorFor={colorFor}
                  total={L.analysis.totals.netSpend}
                />
              </div>
            )}

            <dl className={a.heroFigures}>
              <Figure label="Came in" value={S.income} note={S.salary > 0 ? `${fmtUSD0(S.salary)} of it salary` : 'deposits and pay'} />
              <Figure
                label="Went out"
                value={S.spend}
                note={S.ratio === null ? `${S.txnCount} transactions` : `${fmtPct(S.ratio)} of what came in`}
              />
              <Figure
                label={S.kept >= 0 ? 'Kept' : 'Short by'}
                value={Math.abs(S.kept)}
                tone={S.kept >= 0 ? 'good' : 'critical'}
                note={S.kept >= 0 ? 'still yours at the end' : 'more went out than came in'}
              />
            </dl>
          </section>

          {leftovers > 0 && (
            <button type="button" className={a.nudge} onClick={() => setTab('setup')}>
              <span className={a.nudgeDot} aria-hidden="true" />
              <span>
                <strong>{leftovers} merchant{leftovers === 1 ? '' : 's'}</strong> still need a
                category. They are counted in every total above — naming them just makes the
                picture sharper.
              </span>
              <span className={a.nudgeGo} aria-hidden="true">→</span>
            </button>
          )}

          <div className={a.grid2}>
            <Card
              title="What you had to pay, and what you chose"
              subtitle="Rent and bills behave differently from dinners out — this is the line between them"
            >
              <EssentialSplit summary={S} />
            </Card>

            <Card title="When the money went" subtitle="Darker days cost more. Hover one to see it.">
              <SpendCalendar days={S.days} onPick={(date) => {
                L.setFilters({ ...L.filters, from: date, to: date })
                setTab('spending')
              }} />
            </Card>
          </div>

          <div className={hasPrevious ? a.grid2 : undefined}>
            <Card
              title="What's already spoken for"
              subtitle="Rent, bills and subscriptions that come back every month whatever you do"
            >
              <RecurringPanel items={L.recurring} monthSpend={S.spend} onSelect={inspect} />
            </Card>

            {hasPrevious && (
              <Card
                title={`What changed since ${monthTitle(previousMonth(activeMonth!)).split(' ')[0]}`}
                subtitle='Biggest movements first — the answer to "why was this month different"'
              >
                <MoversPanel
                  movers={S.movers}
                  prevLabel={monthTitle(previousMonth(activeMonth!))}
                  onSelect={byCategory}
                />
              </Card>
            )}
          </div>

          <Card title="Where it went most" subtitle="The places that took the biggest share">
            <TopMerchants items={S.topMerchants} onSelect={inspect} />
            {S.biggest && (
              <p className={a.biggest}>
                Your single largest purchase was{' '}
                <strong>{fmtUSD(S.biggest.amount)}</strong> at{' '}
                <strong>{S.biggest.merchant || S.biggest.description}</strong> on{' '}
                {new Date(`${S.biggest.date}T00:00:00Z`).toLocaleDateString('en-US', {
                  month: 'long', day: 'numeric', timeZone: 'UTC',
                })}.
              </p>
            )}
          </Card>

          <details className={a.audit} open={L.suspects.length > 0}>
            <summary className={a.auditSummary}>
              How this adds up
              <span className={a.auditHint}>
                {L.suspects.length > 0
                  ? `${L.suspects.length} amount${L.suspects.length === 1 ? '' : 's'} may have been counted twice`
                  : 'every row, and what it did to the total'}
              </span>
            </summary>
            <div className={a.auditBody}>
              <Reconcile
                data={L.reconciliation}
                pairs={L.pairs}
                suspects={L.suspects}
                files={L.files}
                accountLabel={accountLabel}
                onAccept={L.setFlowFor}
                onInspect={inspect}
              />
            </div>
          </details>
        </>
      )}

      {/* ------------------------------------------------------ SPENDING */}
      {tab === 'spending' && (
        <>
          <FilterBar
            filters={L.filters}
            setFilters={L.setFilters}
            accounts={L.accounts}
            colorFor={colorFor}
            dateRange={L.fullAnalysis.dateRange}
            shownCount={L.filtered.length}
            totalCount={L.txns.length}
            months={[...monthKeys].reverse()}
          />

          {flash && (
            <div className={a.flash}>
              <span>
                Everything matching <code>{flash.phrase}</code> is now{' '}
                <strong>{flash.category}</strong> — {flash.covered} transaction
                {flash.covered === 1 ? '' : 's'}.
              </span>
              <span className={a.flashActions}>
                <Button variant="ghost" onClick={() => inspect(flash.phrase)}>See them</Button>
                <Button variant="ghost" onClick={() => { L.removeRule(flash.ruleId); setFlash(null) }}>Undo</Button>
                <Button variant="ghost" onClick={() => setFlash(null)}>Dismiss</Button>
              </span>
            </div>
          )}

          <div className={a.grid2}>
            <Card title="Every category" subtitle="Click one to see the transactions behind it">
              <CategoryBars categories={L.analysis.categories} max={20} onSelect={byCategory} />
            </Card>
            <Card title="Share of spending">
              <DonutChart
                rows={L.analysis.categories.map((x) => ({
                  label: x.category, amount: x.amount, share: x.share, count: x.count,
                }))}
                total={L.analysis.totals.netSpend}
                onSelect={byCategory}
              />
            </Card>
          </div>

          <Card title="Every merchant" subtitle="Rolled up, so one company appears once">
            <RankedBars rows={L.analysis.merchants} max={20} unit="visit" onSelect={inspect} />
          </Card>

          {monthKeys.length > 1 && (
            <>
              <Card title="Month by month" subtitle="Spending against income across the whole import">
                <TrendChart months={L.fullAnalysis.months} activeMonth={activeMonth} />
              </Card>

              <Card title="Every month, by account" subtitle="Click a month to look at just that month">
                <MonthTable
                  months={L.fullAnalysis.months}
                  accounts={L.fullAnalysis.accounts}
                  colorFor={colorFor}
                  activeMonth={activeMonth}
                  onPick={(key) => L.selectMonth(activeMonth === key ? null : key)}
                />
              </Card>
            </>
          )}

          <Card title="Which account paid" subtitle="Checking, or which card">
            <FundingSplit
              accounts={L.analysis.accounts}
              colorFor={colorFor}
              total={L.analysis.totals.netSpend}
            />
          </Card>

          <Card title="Category by account" subtitle="Darker means more of it went through that account">
            <Crosstab categories={L.analysis.categories} accounts={L.analysis.accounts} max={99} />
          </Card>

          <Card
            title="Every transaction"
            subtitle="Change a category or how a row counts — your corrections stick"
          >
            <TxnTable
              txns={L.filtered}
              accountLabel={accountLabel}
              colorFor={colorFor}
              onCategory={L.setCategory}
              onFlow={L.setFlow}
              onApplyToAll={applyToAll}
            />
          </Card>
        </>
      )}

      {/* --------------------------------------------------------- SETUP */}
      {tab === 'setup' && (
        <>
          <Card
            title={leftovers > 0 ? 'Sort out what is left' : 'Nothing left to sort'}
            subtitle={leftovers > 0
              ? 'Pick a category and it becomes a rule covering the whole chain'
              : 'Every merchant in the import has a category'}
          >
            <Uncategorized
              rows={L.unknownMerchants}
              txns={L.txns}
              log={L.lookupLog}
              busy={L.lookupBusy}
              cached={Object.keys(L.lookups).length}
              onApply={L.addRule}
              onUndo={L.removeRule}
              onRun={L.runLookup}
              onCancel={L.cancelLookup}
              onClear={L.clearLookups}
              onInspect={inspect}
            />
          </Card>

          <div className={a.grid2}>
            <Card title="Your income" subtitle="Name your employer and we'll find your salary">
              <SalaryPanel
                employers={L.employers}
                profile={L.fullAnalysis.salaryProfile}
                income={L.fullAnalysis.totals.income}
                onAdd={L.addEmployer}
                onRemove={L.removeEmployer}
              />
            </Card>

            <Card title="Your accounts">
              <AccountsPanel
                accounts={L.accounts}
                colorFor={colorFor}
                onChange={L.renameAccount}
                onMerge={L.mergeAccounts}
              />
            </Card>
          </div>

          <div className={a.grid2}>
            <Card title="Imported files" subtitle="Warnings, and a check against each statement's own totals">
              <FilesPanel files={L.files} />
              <div className={a.dropzoneSlot}>
                <Dropzone onFiles={L.importFiles} busy={L.busy} compact />
              </div>
            </Card>

            <Card title="Your own rules" subtitle="These beat the built-in ones">
              <RulesPanel
                customRules={L.customRules}
                seed={null}
                onAdd={L.addRule}
                onRemove={L.removeRule}
              />
            </Card>
          </div>

          <Card title="Privacy and storage">
            <PrivacyPanel
              persistLedger={L.persistLedger}
              onPersistChange={L.setPersistLedger}
              onReset={L.reset}
              onForget={L.forgetEverything}
              txnCount={L.txns.length}
            />
          </Card>
        </>
      )}

      <footer className={a.footer}>
        Vee runs entirely in your browser · the only thing that ever touches the network is
        the optional merchant lookup, and only when you press the button
      </footer>
    </div>
  )
}

/* ------------------------------------------------------------------ bits */

/**
 * The mark: one stroke, folded.
 *
 * The first version drew a V and laid a circle on top of it, which is two ideas
 * arguing. The second drew two overlapping arms, and the cap of one sat on top
 * of the other so the vertex read as a tick rather than a V. This is a SINGLE
 * path with a rounded join, so the fold is exactly symmetric, and the two tones
 * come from a gradient across it rather than from two overlapping shapes.
 *
 * Geometry is exact on a 32 grid: arms symmetric about x=16, and the round caps
 * put the drawn extents at x 4.65-27.35 and y 5.69-26.10 - so the mark is
 * optically centred rather than centred on its control points.
 */
const Brand = () => (
  <div className={a.brand}>
    <svg className={a.mark} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="vee-fold" x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0" stopColor="var(--cat-1)" />
          <stop offset="1" stopColor="var(--cat-3)" />
        </linearGradient>
      </defs>
      <path className={a.markArm} d="M6.6 8.6 L16 22.6 L25.4 8.6" stroke="url(#vee-fold)" />
    </svg>
    <span className={a.wordmark}>
      Vee
      <span className={a.wordmarkFull}>Visual Expense Explorer</span>
    </span>
  </div>
)

const Money = ({ value, tone }: { value: number; tone?: 'good' | 'critical' }) => (
  <span className={tone === 'good' ? a.moneyGood : tone === 'critical' ? a.moneyBad : a.money}>
    {fmtUSD0(value)}
  </span>
)

function Figure({
  label, value, note, tone,
}: {
  label: string
  value: number
  note: string
  tone?: 'good' | 'critical'
}) {
  return (
    <div className={a.figure}>
      <dt className={a.figureLabel}>{label}</dt>
      <dd className={`${a.figureValue} ${tone === 'good' ? a.good : tone === 'critical' ? a.bad : ''}`}>
        {fmtUSD0(value)}
      </dd>
      <dd className={a.figureNote}>{note}</dd>
    </div>
  )
}

function MonthPicker({
  months, active, onSelect,
}: {
  months: string[]
  active: string | null
  onSelect: (key: string | null) => void
}) {
  const at = active ? months.indexOf(active) : -1
  const go = (by: number) => {
    const next = months[at + by]
    if (next) onSelect(next)
  }

  return (
    <div className={a.monthPicker}>
      <button
        type="button"
        className={a.monthArrow}
        onClick={() => go(-1)}
        disabled={at <= 0}
        aria-label="Previous month"
      >
        ‹
      </button>
      <label className={a.monthLabel}>
        <span className="visually-hidden">Month</span>
        <select
          className={a.monthSelect}
          value={active ?? ''}
          onChange={(e) => onSelect(e.target.value || null)}
        >
          {months.map((m) => <option key={m} value={m}>{monthTitle(m)}</option>)}
          <option value="">Everything imported</option>
        </select>
        <span className={a.monthText}>{active ? monthTitle(active) : 'Everything imported'}</span>
      </label>
      <button
        type="button"
        className={a.monthArrow}
        onClick={() => go(1)}
        disabled={at === -1 || at >= months.length - 1}
        aria-label="Next month"
      >
        ›
      </button>
    </div>
  )
}

function Welcome({
  onFiles, busy, theme, setTheme, persistLedger, onPersistChange, onReset, onForget,
}: {
  onFiles: (files: File[]) => void
  busy: boolean
  theme: 'system' | 'light' | 'dark'
  setTheme: (t: 'system' | 'light' | 'dark') => void
  persistLedger: boolean
  onPersistChange: (v: boolean) => void
  onReset: () => void
  onForget: () => void
}) {
  return (
    <>
      <header className={a.header}>
        <Brand />
        <div className={a.headerTools}>
          <Segmented
            label="Colour theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Auto' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>
      </header>

      <div className={a.welcome}>
        <h1 className={a.welcomeTitle}>
          Two statements in.<br />Your month, in plain English.
        </h1>
        <p className={a.welcomeLede}>
          Drop in one checking statement and one credit card statement — from any bank,
          any card. You get where the money went, what you had to pay versus what you
          chose, what you're quietly subscribed to, and what changed since last month.
          Nothing leaves this browser.
        </p>

        <Dropzone onFiles={onFiles} busy={busy} />

        <div className={a.steps}>
          <div className={a.step}>
            <span className={a.stepNum}>1</span>
            <span className={a.stepTitle}>Your checking statement</span>
            <span className={a.stepBody}>
              Sign in to your bank → open the account → find <em>Download</em> or{' '}
              <em>Export</em> near the transaction list → choose <code>CSV</code>.
            </span>
          </div>
          <div className={a.step}>
            <span className={a.stepNum}>2</span>
            <span className={a.stepTitle}>Your credit card statement</span>
            <span className={a.stepBody}>
              Same idea from the card's page. On a card that lives in an app, look under
              the monthly statement for <em>Export Transactions</em>.
            </span>
          </div>
          <div className={a.step}>
            <span className={a.stepNum}>3</span>
            <span className={a.stepTitle}>Drop them both in</span>
            <span className={a.stepBody}>
              Vee matches the columns by name rather than by bank, so it reads exports it
              has never seen before. PDF statements work too.
            </span>
          </div>
        </div>

        <details className={a.privacyFold}>
          <summary className={a.privacySummary}>Is this safe?</summary>
          <div className={a.privacyBody}>
            <PrivacyPanel
              persistLedger={persistLedger}
              onPersistChange={onPersistChange}
              onReset={onReset}
              onForget={onForget}
              txnCount={0}
            />
          </div>
        </details>
      </div>
    </>
  )
}

/** Export the current slice as a normalised CSV, via a blob in this tab only. */
function exportCsv(txns: Txn[], accountLabel: (id: string) => string): void {
  const head = ['Date', 'Merchant', 'Description', 'Account', 'Category', 'Counts as', 'Amount out']
  const esc = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const lines = [
    head.join(','),
    ...txns.map((t) => [
      t.date, esc(t.merchant), esc(t.description), esc(accountLabel(t.accountId)),
      esc(t.category), t.flow, t.amount.toFixed(2),
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `vee-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
