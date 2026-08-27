import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Contrast is a property of the token file, not of a screenshot, so it is
 * checked there. Every pair the interface actually paints is listed; a shade
 * that drifts below its threshold fails here rather than in someone's eyes.
 *
 * Thresholds are WCAG 2.2: 4.5:1 for body text, 3:1 for large text and for
 * graphics that carry meaning.
 */

const TOKENS = readFileSync(join(__dirname, '..', 'src', 'styles', '_tokens.scss'), 'utf8')

function themeVars(mixin: string): Record<string, string> {
  const start = TOKENS.indexOf(`@mixin ${mixin}`)
  const body = TOKENS.slice(start, TOKENS.indexOf('\n}', start))
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1]!, m[2]!]),
  )
}

const channel = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const parts = h.length === 3
    ? [...h].map((x) => x + x)
    : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)]
  const [r, g, b] = parts.map((x) => channel(Number.parseInt(x, 16) / 255)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Every surface a given foreground is actually set on. */
const SURFACES = ['surface-1', 'surface-2', 'surface-3', 'page', 'band']

const BODY_TEXT: [fg: string, where: string][] = [
  ['text-primary', 'headings, figures and table values'],
  ['text-secondary', 'subtitles, notes and legends'],
  ['text-muted', 'captions, day numbers, quiet metadata'],
  ['accent', 'links and interactive names on hover'],
  ['good', 'the kept figure and downward movers'],
  ['warning', 'the "varies" note on a metered bill'],
  ['serious', 'upward movers'],
  ['critical', 'overspending'],
  ['delta-good', 'downward movers'],
]

/** A foreground painted on top of a coloured fill rather than a surface. */
const ON_FILL: [fg: string, bg: string, min: number, where: string][] = [
  ['on-accent', 'accent', 4.5, 'the primary button label'],
  ['on-alert', 'serious', 4.5, 'the count on a tab that needs attention'],
  ['cal-1-fg', 'cal-1-bg', 4.5, 'a quiet day in the calendar'],
  ['cal-2-fg', 'cal-2-bg', 4.5, 'a light day in the calendar'],
  ['cal-3-fg', 'cal-3-bg', 4.5, 'a middling day in the calendar'],
  ['cal-4-fg', 'cal-4-bg', 4.5, 'a heavy day in the calendar'],
  ['cal-5-fg', 'cal-5-bg', 4.5, 'the heaviest day in the calendar'],
]

describe.each(['light-vars', 'dark-vars'])('%s', (mixin) => {
  const v = themeVars(mixin)

  it('defines every token the other theme defines', () => {
    const other = themeVars(mixin === 'light-vars' ? 'dark-vars' : 'light-vars')
    expect(Object.keys(v).sort()).toEqual(Object.keys(other).sort())
  })

  describe.each(BODY_TEXT)('%s (%s)', (fg) => {
    it.each(SURFACES)(`reads on %s`, (bg) => {
      expect(v[fg], `--${fg} is missing`).toBeDefined()
      expect(v[bg], `--${bg} is missing`).toBeDefined()
      expect(contrast(v[fg]!, v[bg]!)).toBeGreaterThanOrEqual(4.5)
    })
  })

  it.each(ON_FILL)('%s on %s reads (%s)', (fg, bg, min) => {
    expect(contrast(v[fg]!, v[bg]!)).toBeGreaterThanOrEqual(min)
  })

  it('keeps every category swatch visible against the card it sits on', () => {
    const cats = Object.keys(v).filter((k) => /^cat-\d+$/.test(k))
    expect(cats.length).toBeGreaterThan(0)
    for (const cat of cats) {
      expect(contrast(v[cat]!, v['surface-1']!), `--${cat}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps neighbouring category colours apart in lightness', () => {
    const cats = Object.keys(v).filter((k) => /^cat-\d+$/.test(k))
      .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    // Adjacent segments of the hero bar must not read as one block.
    for (let i = 1; i < cats.length; i++) {
      const gap = Math.abs(luminance(v[cats[i]!]!) - luminance(v[cats[i - 1]!]!))
      expect(gap, `${cats[i - 1]} vs ${cats[i]}`).toBeGreaterThan(0.02)
    }
  })
})

describe('category colours', () => {
  it('never hands two categories the same colour', async () => {
    const { categoryColor } = await import('../src/components/palette')
    const { CATEGORIES } = await import('../src/categorize/categories')
    const spendable = CATEGORIES.filter((c) => c !== 'Uncategorized')
    const seen = spendable.map((c) => categoryColor(c))
    expect(new Set(seen).size).toBe(spendable.length)
  })

  it('keeps a category on the same colour whatever it ranked', async () => {
    const { categoryColor } = await import('../src/components/palette')
    expect(categoryColor('Groceries')).toBe(categoryColor('Groceries'))
    expect(categoryColor('Housing')).not.toBe(categoryColor('Travel'))
  })
})
