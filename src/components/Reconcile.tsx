import type { Flow } from '../types'
import type { Reconciliation } from '../analytics/reconcile'
import type { InternalPair, SuspectPair } from '../analytics/pairing'
import type { FileRecord } from '../state/useLedger'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import { Button, Empty } from './ui'
import s from './reconcile.module.scss'

/**
 * "Where did that number come from?"
 *
 * Everything a total quietly did on your behalf is stated here: what was left
 * out, what was folded together, and what the app suspects but refused to
 * decide for you.
 */
export function Reconcile({
  data, pairs, suspects, files, accountLabel, onAccept, onInspect,
}: {
  data: Reconciliation
  pairs: InternalPair[]
  suspects: SuspectPair[]
  files: FileRecord[]
  accountLabel: (id: string) => string
  onAccept: (ids: string[], flow: Flow) => void
  onInspect: (query: string) => void
}) {
  const duplicates = files.flatMap((f) => f.notes.filter((n) => n.kind === 'near'))
  const leftOver = data.income - data.netSpend

  return (
    <div className={s.wrap}>
      <div className={s.equation}>
        <Term label="Money in" value={fmtUSD0(data.income)} />
        <span className={s.op}>−</span>
        <Term label="Spending" value={fmtUSD0(data.netSpend)} />
        <span className={s.op}>=</span>
        <Term
          label="Left over"
          value={fmtUSD0(leftOver)}
          tone={leftOver >= 0 ? 'good' : 'critical'}
        />
        <span className={s.aside}>
          {fmtUSD0(data.excludedTotal)} moved between your own accounts and was left out
          of both.
        </span>
      </div>

      <table className={s.table}>
        <caption className={s.caption}>
          Every one of the {data.txnCount.toLocaleString()} rows is in exactly one of
          these buckets.
        </caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            <th scope="col" className={s.num}>Rows</th>
            <th scope="col" className={s.num}>Amount</th>
            <th scope="col">What it does to the total</th>
          </tr>
        </thead>
        <tbody>
          {data.buckets.map((b) => (
            <tr key={b.flow} className={b.counts ? undefined : s.dim}>
              <th scope="row" className={s.rowHead}>{b.label}</th>
              <td className={s.num}>{b.count.toLocaleString()}</td>
              <td className={s.num}>{fmtUSD(Math.abs(b.amount))}</td>
              <td className={s.note}>{b.explanation}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className={s.flags}>
        <Flag
          tone={data.uncategorized.count > 0 ? 'info' : 'ok'}
          title={`${data.uncategorized.count} uncategorised`}
          body={
            data.uncategorized.count === 0
              ? 'Every row has a category.'
              : `Worth ${fmtUSD0(data.uncategorized.amount)}. These are counted in full — not having a name for something does not make it free.`
          }
        />
        <Flag
          tone={data.unidentifiedIncome.count > 0 ? 'warn' : 'ok'}
          title={`${data.unidentifiedIncome.count} deposit${data.unidentifiedIncome.count === 1 ? '' : 's'} not matched to an employer`}
          body={
            data.unidentifiedIncome.count === 0
              ? 'All money in is accounted for as pay.'
              : `${fmtUSD0(data.unidentifiedIncome.amount)} arrived that is counted as income but may be a transfer in, a reimbursement or a refund.`
          }
        />
        <Flag
          tone={data.lowConfidence > 0 ? 'warn' : 'ok'}
          title={`${data.lowConfidence} row${data.lowConfidence === 1 ? '' : 's'} read from a PDF layout`}
          body={
            data.lowConfidence === 0
              ? 'Everything came from a CSV export.'
              : 'PDF parsing is approximate. Prefer the CSV export where the bank offers one.'
          }
        />
      </div>

      <section className={s.section}>
        <h3 className={s.h3}>Each account, in and out</h3>
        <p className={s.lede}>
          On a card, charges and the payments you made against them should roughly
          cancel over a long enough window. A big gap means one side is missing from
          the import — and a missing payment is what makes a month look twice as
          expensive as it was.
        </p>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col" className={s.num}>Charges</th>
                <th scope="col" className={s.num}>Payments in</th>
                <th scope="col" className={s.num}>Paid out</th>
                <th scope="col" className={s.num}>Transferred</th>
                <th scope="col" className={s.num}>Money in</th>
                <th scope="col" className={s.num}>Unsettled</th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a.accountId}>
                  <th scope="row" className={s.rowHead}>{a.label}</th>
                  <td className={s.num}>{fmtUSD0(a.charges)}</td>
                  <td className={s.num}>{a.paymentsIn ? fmtUSD0(a.paymentsIn) : dash}</td>
                  <td className={s.num}>{a.paymentsOut ? fmtUSD0(a.paymentsOut) : dash}</td>
                  <td className={s.num}>
                    {a.transfersIn || a.transfersOut
                      ? fmtUSD0(a.transfersOut - a.transfersIn)
                      : dash}
                  </td>
                  <td className={s.num}>{a.income ? fmtUSD0(a.income) : dash}</td>
                  <td className={`${s.num} ${a.unsettled !== null && Math.abs(a.unsettled) > 500 ? s.bad : ''}`}>
                    {a.unsettled === null ? dash : fmtUSD0(a.unsettled)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={s.section}>
        <h3 className={s.h3}>Money moved between your own accounts</h3>
        {pairs.length === 0 ? (
          <Empty>Nothing matched up as an internal transfer in this slice.</Empty>
        ) : (
          <ul className={s.pairList}>
            {pairs.map((p) => (
              <li key={p.outId} className={s.pair}>
                <span className={s.pairAmount}>{fmtUSD0(p.amount)}</span>
                <span className={s.pairBody}>
                  <strong>{accountLabel(p.outAccountId)}</strong> {p.outLabel}
                  <span className={s.arrow} aria-label="to"> → </span>
                  <strong>{accountLabel(p.inAccountId)}</strong> {p.inLabel}
                </span>
                <span className={s.pairMeta}>
                  {p.date}
                  {p.gap > 0 && ` · ${p.gap} day${p.gap === 1 ? '' : 's'} apart`}
                  {' · '}
                  {p.flow === 'card_payment' ? 'card payment' : 'transfer'}, not counted
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {suspects.length > 0 && (
        <section className={s.section}>
          <h3 className={s.h3}>Possibly the same money, twice</h3>
          <p className={s.lede}>
            An amount left one account and an identical amount arrived in another within
            a few days, but nothing on either row said so. If these are the same money,
            counting the outbound side as spending overstates the month. Nothing has
            been decided for you.
          </p>
          <ul className={s.pairList}>
            {suspects.map((p) => (
              <li key={p.outId} className={`${s.pair} ${s.suspect}`}>
                <span className={s.pairAmount}>{fmtUSD0(p.amount)}</span>
                <span className={s.pairBody}>
                  <strong>{accountLabel(p.outAccountId)}</strong> {p.outLabel}
                  <span className={s.arrow} aria-label="to"> → </span>
                  <strong>{accountLabel(p.inAccountId)}</strong> {p.inLabel}
                </span>
                <span className={s.pairMeta}>
                  {p.date}
                  {p.gap > 0 && ` · ${p.gap} day${p.gap === 1 ? '' : 's'} apart`}
                </span>
                <span className={s.pairActions}>
                  <Button onClick={() => onAccept([p.outId, p.inId], 'transfer')}>
                    Same money — stop counting
                  </Button>
                  <Button variant="ghost" onClick={() => onInspect(p.outLabel)}>Look</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {duplicates.length > 0 && (
        <section className={s.section}>
          <h3 className={s.h3}>{duplicates.length} rows folded into ones already here</h3>
          <p className={s.lede}>
            These arrived worded differently but describe a transaction the ledger
            already had — a PDF statement and a CSV export of the same month, usually.
            Each is counted once.
          </p>
          <div className={s.scroll}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col" className={s.num}>Amount</th>
                  <th scope="col">Kept</th>
                  <th scope="col">Folded in</th>
                </tr>
              </thead>
              <tbody>
                {duplicates.slice(0, 40).map((n, i) => (
                  <tr key={`${n.kept}-${i}`}>
                    <td>{n.date}</td>
                    <td className={s.num}>{fmtUSD(Math.abs(n.amount))}</td>
                    <td className={s.note}>{n.kept} <span className={s.src}>{n.keptSource}</span></td>
                    <td className={s.note}>{n.dropped} <span className={s.src}>{n.droppedSource}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

const dash = <span className={s.dash}>—</span>

const Term = ({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'critical' }) => (
  <span className={s.term}>
    <span className={s.termLabel}>{label}</span>
    <span className={`${s.termValue} ${tone === 'good' ? s.good : tone === 'critical' ? s.bad : ''}`}>
      {value}
    </span>
  </span>
)

const Flag = ({ tone, title, body }: { tone: 'ok' | 'info' | 'warn'; title: string; body: string }) => (
  <div className={`${s.flag} ${tone === 'warn' ? s.flagWarn : tone === 'ok' ? s.flagOk : ''}`}>
    <span className={s.flagTitle}>{title}</span>
    <span className={s.flagBody}>{body}</span>
  </div>
)
