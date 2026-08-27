import type { CSSProperties, ReactNode } from 'react'
import { useCallback, useEffect, useState } from 'react'
import s from './ui.module.scss'

export const SERIES_VARS = ['--series-1', '--series-2', '--series-3', '--series-4'] as const

/**
 * Colour follows the ENTITY, not its rank: the slot is derived from the
 * account's position in the stable account list, so filtering a series out
 * never repaints the survivors. Past four accounts the tail folds to grey
 * rather than inventing a hue.
 */
export function seriesColor(index: number): string {
  const v = SERIES_VARS[index]
  return v ? `var(${v})` : 'var(--de-emphasis)'
}

export function Card({
  title, subtitle, actions, children, className,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className ? `${s.card} ${className}` : s.card}>
      {(title || actions) && (
        <header className={s.cardHeader}>
          <div>
            {title && <h2 className={s.cardTitle}>{title}</h2>}
            {subtitle && <p className={s.cardSub}>{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function StatTile({
  label, value, note, hero, tone = 'neutral',
}: {
  label: string
  value: string
  note?: ReactNode
  hero?: boolean
  tone?: 'neutral' | 'good' | 'critical'
}) {
  const toneClass = tone === 'good' ? s.good : tone === 'critical' ? s.critical : s.tileAccent
  return (
    <div className={s.tile}>
      <span className={s.tileLabel}>{label}</span>
      <span className={`${s.tileValue} ${hero ? s.tileHero : ''} ${toneClass}`}>{value}</span>
      {note && <span className={s.tileNote}>{note}</span>}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; kind?: 'swatch' | 'line' }[] }) {
  return (
    <div className={s.legend}>
      {items.map((i) => (
        <span key={i.label} className={s.legendItem}>
          <span
            className={i.kind === 'line' ? s.lineKey : s.swatch}
            style={{ background: i.color }}
            aria-hidden="true"
          />
          {i.label}
        </span>
      ))}
    </div>
  )
}

export function Chip({
  active, onClick, children, color,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  color?: string
}) {
  return (
    <button type="button" className={s.chip} aria-pressed={active} onClick={onClick}>
      {color && <span className={s.swatch} style={{ background: color }} aria-hidden="true" />}
      {children}
    </button>
  )
}

export function Button({
  children, onClick, variant = 'default', disabled, type = 'button', title,
}: {
  children: ReactNode
  onClick?: () => void
  variant?: 'default' | 'primary' | 'ghost'
  disabled?: boolean
  type?: 'button' | 'submit'
  title?: string
}) {
  const cls = variant === 'primary' ? `${s.button} ${s.buttonPrimary}`
    : variant === 'ghost' ? `${s.button} ${s.buttonGhost}`
    : s.button
  return (
    <button type={type} className={cls} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  )
}

export function Segmented<T extends string>({
  value, options, onChange, label,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className={s.toggleRow} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={s.toggleItem}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className={s.empty}>{children}</p>
)

export interface TooltipState {
  /** CSS pixels relative to the chart wrapper. */
  left: number
  top: number
  title: string
  rows: { label: string; value: string; color?: string }[]
}

export function Tooltip({ state, style }: { state: TooltipState; style?: CSSProperties }) {
  return (
    <div className={s.tooltip} style={{ left: state.left, top: state.top, ...style }} role="status">
      <div className={s.tooltipTitle}>{state.title}</div>
      {state.rows.map((r) => (
        <div key={r.label} className={s.tooltipRow}>
          <span className={s.tooltipRowLabel}>
            {r.color && <span className={s.swatch} style={{ background: r.color }} aria-hidden="true" />}
            {r.label}
          </span>
          <span>{r.value}</span>
        </div>
      ))}
    </div>
  )
}

export type Theme = 'system' | 'light' | 'dark'

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const v = localStorage.getItem('vee:theme') ?? localStorage.getItem('expense-lens:theme')
      return v === 'light' || v === 'dark' ? v : 'system'
    } catch { return 'system' }
  })

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
    try { localStorage.setItem('vee:theme', theme) } catch { /* ignore */ }
  }, [theme])

  const set = useCallback((t: Theme) => setTheme(t), [])
  return [theme, set]
}

export interface TabDef<T extends string> {
  value: T
  label: string
  /** Small pill after the label - a count, or a nudge when something needs attention. */
  badge?: string | number
  alert?: boolean
}

export function Tabs<T extends string>({
  value, tabs, onChange, label,
}: {
  value: T
  tabs: TabDef<T>[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className={s.tabs} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          className={s.tab}
          onClick={() => onChange(t.value)}
        >
          {t.label}
          {t.badge !== undefined && t.badge !== 0 && (
            <span className={`${s.tabCount} ${t.alert ? s.tabCountAlert : ''}`}>{t.badge}</span>
          )}
        </button>
      ))}
    </div>
  )
}
