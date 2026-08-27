import { CATEGORY_COLOR_ORDER, FALLBACK } from '../categorize/categories'

/**
 * A category keeps its colour.
 *
 * The slot comes from a fixed list, not from rank, so Groceries is the same
 * green in a month where it was your biggest cost and in a month where it was
 * your smallest. Colour that reshuffles between months makes two summaries
 * impossible to compare, which is most of what a summary is for.
 *
 * There are more categories than slots, so the list wraps. A bare wrap would
 * hand Travel the same navy as Housing and put them side by side in the hero
 * bar as one indistinguishable block, so each further cycle is tinted towards
 * the card behind it - same hue, plainly lighter, still stable per category.
 */
const SLOTS = 10
const TINTS = ['100%', '58%', '34%']

export function categoryColor(category: string): string {
  if (category === FALLBACK) return 'var(--cat-rest)'
  const at = CATEGORY_COLOR_ORDER.indexOf(category)
  if (at === -1) return 'var(--cat-rest)'
  const slot = `var(--cat-${(at % SLOTS) + 1})`
  const tint = TINTS[Math.floor(at / SLOTS)] ?? TINTS[TINTS.length - 1]!
  return tint === '100%' ? slot : `color-mix(in srgb, ${slot} ${tint}, var(--surface-1))`
}

/** Non-spend buckets that should never be painted like a category. */
export const isNeutralCategory = (category: string): boolean =>
  category === 'Transfers' || category === 'Card Payments' || category === 'Income'
