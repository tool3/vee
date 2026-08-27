import { useState } from 'react'
import type { Flow, Txn } from '../types'
import { ALL_CATEGORIES } from '../categorize/categories'
import { fmtUSD } from '../lib/money'
import { Button, Empty } from './ui'
import s from './tables.module.scss'

const FLOW_LABEL: Record<Flow, string> = {
  spend: 'Spend',
  refund: 'Refund',
  income: 'Income',
  card_payment: 'Card payment',
  transfer: 'Transfer',
}

const PAGE = 60

export function TxnTable({
  txns, accountLabel, colorFor, onCategory, onFlow, onApplyToAll,
}: {
  txns: Txn[]
  accountLabel: (id: string) => string
  colorFor: (id: string) => string
  onCategory: (id: string, category: string) => void
  onFlow: (id: string, flow: Flow) => void
  /** Turn this row's category into a rule covering every row like it. */
  onApplyToAll: (txn: Txn) => void
}) {
  const [page, setPage] = useState(0)
  if (txns.length === 0) return <Empty>No transactions match these filters.</Empty>

  const pages = Math.ceil(txns.length / PAGE)
  const current = Math.min(page, pages - 1)
  const slice = txns.slice(current * PAGE, current * PAGE + PAGE)

  return (
    <>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Merchant</th>
              <th scope="col">Source</th>
              <th scope="col">Category</th>
              <th scope="col">Counts as</th>
              <th scope="col" className={s.num}>Amount</th>
              <th scope="col"><span className="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {slice.map((t) => {
              const excluded = t.flow === 'transfer' || t.flow === 'card_payment'
              const inflow = t.amount < 0
              return (
                <tr key={t.id}>
                  <td className={s.date}>{t.date}</td>
                  <td>
                    <div className={s.desc} title={t.description}>
                      {t.merchant || t.description}
                      {t.confidence === 'low' && (
                        <>
                          {' '}
                          <span className={`${s.badge} ${s.badgeLow}`} title="Read from a PDF layout — worth a look">
                            PDF
                          </span>
                        </>
                      )}
                    </div>
                    {t.merchant && t.merchant !== t.description && (
                      <div className={`${s.desc} ${s.raw}`} title={t.description}>{t.description}</div>
                    )}
                  </td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{ width: 9, height: 9, borderRadius: 3, background: colorFor(t.accountId), flex: 'none' }}
                        aria-hidden="true"
                      />
                      {accountLabel(t.accountId)}
                    </span>
                  </td>
                  <td>
                    <select
                      className={s.select}
                      value={t.category}
                      aria-label={`Category for ${t.merchant || t.description}`}
                      onChange={(e) => onCategory(t.id, e.target.value)}
                    >
                      {ALL_CATEGORIES.includes(t.category) ? null : <option value={t.category}>{t.category}</option>}
                      {ALL_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      className={s.select}
                      value={t.flow}
                      aria-label={`How ${t.merchant || t.description} is counted`}
                      onChange={(e) => onFlow(t.id, e.target.value as Flow)}
                    >
                      {(Object.keys(FLOW_LABEL) as Flow[]).map((f) => (
                        <option key={f} value={f}>{FLOW_LABEL[f]}</option>
                      ))}
                    </select>
                  </td>
                  <td className={`${s.num} ${excluded ? s.excluded : inflow ? s.inflow : s.outflow}`}>
                    {fmtUSD(Math.abs(t.amount))}
                    {inflow && !excluded ? ' in' : ''}
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      onClick={() => onApplyToAll(t)}
                      title={`File every transaction like this one under ${t.category}`}
                    >
                      Apply to all
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className={s.pager}>
          <Button variant="ghost" onClick={() => setPage(Math.max(0, current - 1))} disabled={current === 0}>
            ← Previous
          </Button>
          <span>Page {current + 1} of {pages}</span>
          <Button variant="ghost" onClick={() => setPage(Math.min(pages - 1, current + 1))} disabled={current >= pages - 1}>
            Next →
          </Button>
        </div>
      )}
    </>
  )
}
