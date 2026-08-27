import type { AccountTotal, MonthTotal } from '../analytics/aggregate'
import { fmtPct, fmtUSD0 } from '../lib/money'
import { monthLabel } from '../lib/dates'
import { Empty } from './ui'
import s from './panels.module.scss'

/**
 * The month-level view: one row per calendar month, spend broken out by the
 * account it left from, against that month's income.
 *
 * Months clipped by the statement period are flagged rather than dropped -
 * a half-imported month otherwise reads as a suspiciously cheap one.
 */
export function MonthTable({
  months, accounts, colorFor, activeMonth, onPick,
}: {
  months: MonthTotal[]
  accounts: AccountTotal[]
  colorFor: (id: string) => string
  activeMonth: string | null
  onPick: (key: string) => void
}) {
  if (months.length === 0) return <Empty>No months to break down yet.</Empty>

  const totals = {
    spend: months.reduce((x, m) => x + m.spend, 0),
    income: months.reduce((x, m) => x + m.income, 0),
    byAccount: accounts.map((a) =>
      months.reduce((x, m) => x + (m.byAccount[a.accountId] ?? 0), 0)),
  }

  return (
    <div className={s.tableScrollWrap}>
      <table className={s.monthTable}>
        <caption className="visually-hidden">
          Spending and income by month, broken down by funding source
        </caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            {accounts.map((a) => (
              <th key={a.accountId} scope="col">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span
                    style={{ width: 8, height: 8, borderRadius: 2, background: colorFor(a.accountId) }}
                    aria-hidden="true"
                  />
                  {a.label}
                </span>
              </th>
            ))}
            <th scope="col">Total out</th>
            <th scope="col">Income</th>
            <th scope="col">Spent / income</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.key} className={activeMonth === m.key ? s.monthRowActive : undefined}>
              <td>
                <button type="button" className={s.monthLink} onClick={() => onPick(m.key)}>
                  {monthLabel(m.key)}
                </button>
                {m.partial && <span className={s.monthPartial} title="The imported statements do not cover this whole month">partial</span>}
              </td>
              {accounts.map((a) => {
                const v = m.byAccount[a.accountId] ?? 0
                return (
                  <td key={a.accountId}>
                    {v === 0 ? <span style={{ color: 'var(--text-muted)' }}>—</span> : fmtUSD0(v)}
                  </td>
                )
              })}
              <td>{fmtUSD0(m.spend)}</td>
              <td>{m.income === 0 ? <span style={{ color: 'var(--text-muted)' }}>—</span> : fmtUSD0(m.income)}</td>
              <td className={`${s.ratioCell} ${m.ratio !== null && m.ratio >= 1 ? s.ratioOver : ''}`}>
                {m.ratio === null ? '—' : fmtPct(m.ratio)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>All months</td>
            {totals.byAccount.map((v, i) => (
              <td key={accounts[i]?.accountId ?? i}>{fmtUSD0(v)}</td>
            ))}
            <td>{fmtUSD0(totals.spend)}</td>
            <td>{fmtUSD0(totals.income)}</td>
            <td className={s.ratioCell}>
              {totals.income > 0 ? fmtPct(totals.spend / totals.income) : '—'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
