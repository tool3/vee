import { useState } from 'react'
import type { SalaryProfile } from '../analytics/aggregate'
import { fmtUSD, fmtUSD0 } from '../lib/money'
import { monthLabel } from '../lib/dates'
import { Button } from './ui'
import s from './panels.module.scss'

const CADENCE_LABEL: Record<NonNullable<SalaryProfile['cadence']>, string> = {
  monthly: 'Monthly',
  'semi-monthly': 'Twice a month',
  biweekly: 'Every two weeks',
  weekly: 'Weekly',
  irregular: 'Irregular',
}

/**
 * Naming an employer is what turns "some money arrived" into "this is my
 * salary". Everything else about income stays a guess, and is labelled as one.
 */
export function SalaryPanel({
  employers, profile, income, onAdd, onRemove,
}: {
  employers: string[]
  profile: SalaryProfile
  income: number
  onAdd: (name: string) => void
  onRemove: (name: string) => void
}) {
  const [draft, setDraft] = useState('')
  const matched = new Set(profile.employers.map((e) => e.toLowerCase()))

  return (
    <div>
      <form
        className={s.ruleForm}
        onSubmit={(e) => { e.preventDefault(); onAdd(draft); setDraft('') }}
      >
        <label className={s.field}>
          <span className={s.fieldLabel}>Employer name as it appears on the deposit</span>
          <input
            className={s.fieldWide}
            value={draft}
            placeholder="e.g. Synectmedia"
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <Button type="submit" variant="primary">Find my pay</Button>
      </form>

      {employers.length === 0 ? (
        <p className={s.callout}>
          Name your employer and every deposit matching it is counted as salary rather
          than as an unidentified credit. Partial names work — <code>Synect</code> matches
          <code> SYNECTMEDIA DES:PAYROLL ID:… INDN:TAL H</code>. That gives you a real
          monthly salary figure and lets the headline ratio be measured against pay
          instead of against every dollar that happened to land in the account.
        </p>
      ) : (
        <>
          {employers.map((name) => {
            const found = [...matched].some((m) => m.includes(name.toLowerCase()) || name.toLowerCase().includes(m))
            return (
              <div key={name} className={s.employerRow}>
                <span className={s.employerName}>{name}</span>
                <span className={s.employerMeta}>
                  {found ? 'matched' : 'no deposits matched'}
                </span>
                <Button variant="ghost" onClick={() => onRemove(name)} title={`Stop tracking ${name}`}>✕</Button>
              </div>
            )
          })}

          {profile.deposits > 0 ? (
            <>
              <div className={s.salaryGrid}>
                <div className={s.salaryCell}>
                  <span className={s.salaryLabel}>Monthly salary</span>
                  <span className={s.salaryValue}>
                    {profile.monthlyMedian === null ? '—' : fmtUSD0(profile.monthlyMedian)}
                  </span>
                  <span className={s.salarySub}>median of complete months</span>
                </div>
                <div className={s.salaryCell}>
                  <span className={s.salaryLabel}>Per paycheque</span>
                  <span className={s.salaryValue}>
                    {profile.perDeposit === null ? '—' : fmtUSD0(profile.perDeposit)}
                  </span>
                  <span className={s.salarySub}>
                    {profile.cadence ? CADENCE_LABEL[profile.cadence] : '—'}
                  </span>
                </div>
                <div className={s.salaryCell}>
                  <span className={s.salaryLabel}>Deposits found</span>
                  <span className={s.salaryValue}>{profile.deposits}</span>
                  <span className={s.salarySub}>across {profile.byMonth.length} month{profile.byMonth.length === 1 ? '' : 's'}</span>
                </div>
                <div className={s.salaryCell}>
                  <span className={s.salaryLabel}>Other income</span>
                  <span className={s.salaryValue}>
                    {fmtUSD0(Math.max(0, income - profile.byMonth.reduce((x, m) => x + m.amount, 0)))}
                  </span>
                  <span className={s.salarySub}>not matched to an employer</span>
                </div>
              </div>

              <div className={s.tableScrollWrap}>
                <table className={s.monthTable}>
                  <caption className="visually-hidden">Salary received by month</caption>
                  <thead>
                    <tr>
                      <th scope="col">Month</th>
                      <th scope="col">Deposits</th>
                      <th scope="col">Salary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.byMonth.map((m) => (
                      <tr key={m.key}>
                        <td>{monthLabel(m.key)}</td>
                        <td>{m.deposits}</td>
                        <td>{fmtUSD(m.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className={s.callout}>
              No deposits matched. Open the transactions table, find the deposit, and
              copy the name exactly as the bank printed it — banks abbreviate, so
              "Synect Media Inc" may appear as <code>SYNECTMEDIA</code>.
            </p>
          )}
        </>
      )}
    </div>
  )
}
