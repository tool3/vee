import type { AccountTotal, CategoryTotal } from '../analytics/aggregate'
import { fmtUSD0 } from '../lib/money'
import { Empty } from './ui'
import s from './tables.module.scss'

/**
 * Category × funding source. A grid comparing magnitude, so the cell wash is a
 * SEQUENTIAL single hue (light = near zero). Every cell also carries its number,
 * so nothing is encoded by colour alone.
 */
export function Crosstab({
  categories, accounts, max = 14,
}: {
  categories: CategoryTotal[]
  accounts: AccountTotal[]
  max?: number
}) {
  if (categories.length === 0 || accounts.length === 0) {
    return <Empty>Nothing to cross-tabulate yet.</Empty>
  }

  const rows = categories.slice(0, max)
  const peak = Math.max(
    1,
    ...rows.flatMap((r) => accounts.map((a) => r.byAccount[a.accountId] ?? 0)),
  )

  const wash = (v: number): string => {
    if (v <= 0) return 'transparent'
    const t = Math.min(v / peak, 1)
    // Six discrete steps of one hue, so adjacent classes never blur.
    const step = t < 0.08 ? 100 : t < 0.2 ? 250 : t < 0.4 ? 400 : t < 0.65 ? 450 : t < 0.85 ? 550 : 700
    return `var(--seq-${step})`
  }
  // Ink flips on the dark end of the ramp so the number always clears contrast.
  const ink = (v: number): string =>
    v > 0 && v / peak >= 0.4 ? '#fff' : 'var(--text-primary)'

  const colTotal = (id: string): number =>
    rows.reduce((sum, r) => sum + (r.byAccount[id] ?? 0), 0)

  return (
    <div className={s.scroll}>
      <table className={s.matrix}>
        <caption className="visually-hidden">
          Spending by category and funding source, in US dollars
        </caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            {accounts.map((a) => <th key={a.accountId} scope="col">{a.label}</th>)}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.category}>
              <th scope="row" className={s.matrixName}>{r.category}</th>
              {accounts.map((a) => {
                const v = r.byAccount[a.accountId] ?? 0
                return (
                  <td
                    key={a.accountId}
                    style={{ background: wash(v), color: ink(v) }}
                  >
                    {v > 0 ? fmtUSD0(v) : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                  </td>
                )
              })}
              <td className={s.matrixTotal}>{fmtUSD0(r.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={s.footRow}>
            <th scope="row" className={s.matrixName}>Total</th>
            {accounts.map((a) => (
              <td key={a.accountId}>{fmtUSD0(colTotal(a.accountId))}</td>
            ))}
            <td>{fmtUSD0(rows.reduce((sum, r) => sum + r.amount, 0))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
