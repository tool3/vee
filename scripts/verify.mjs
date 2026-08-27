/**
 * End-to-end check against the built app: imports the fixture statements the
 * way a person would, then asserts the numbers on screen reconcile.
 *
 *   npm run build && npm run verify
 *
 * Needs a local Chromium. Set CHROME to override the executable path.
 */
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', 'dist')
const FIX = join(HERE, '..', 'tests', 'fixtures')
const PORT = 4399
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2',
}

const server = createServer((q, r) => {
  const u = (q.url ?? '/').split('?')[0]
  let p = join(ROOT, u === '/' ? 'index.html' : u)
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(ROOT, 'index.html')
  r.setHeader('Content-Type', MIME[extname(p)] ?? 'application/octet-stream')
  r.end(readFileSync(p))
}).listen(PORT)

let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  ${detail}` : ''}`)
  if (!ok) failures++
}
const money = (s) => Number.parseFloat(String(s).replace(/[^0-9.-]/g, '')) || 0

const browser = await chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  args: ['--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
const errors = []
const offOrigin = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('request', (r) => { if (!r.url().startsWith(`http://localhost:${PORT}`)) offOrigin.push(r.url()) })

/**
 * The optional merchant lookup is intercepted rather than allowed out, so this
 * script asserts the exact URL the app would put on the wire - which is how we
 * prove no amount, date, account or reference number can leak - without
 * depending on Wikidata being up.
 */
const wire = []
await page.route('https://www.wikidata.org/**', async (route) => {
  const url = route.request().url()
  wire.push(url)
  const term = new URL(url).searchParams.get('search') ?? ''
  const body = term.includes('meridian')
    ? { search: [{ label: 'Meridian', description: 'Italian restaurant in Brooklyn' }] }
    : { search: [] }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
})
await page.route('https://en.wikipedia.org/**', async (route) => {
  wire.push(route.request().url())
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ query: { search: [] } }) })
})

const goTab = async (name) => {
  await page.locator(`button[role=tab]:has-text("${name}")`).click()
  await page.waitForTimeout(400)
}

/** Read a labelled figure from the hero or the reconciliation equation. */
const figure = (label) => page.evaluate((want) => {
  const num = (s) => Number.parseFloat(String(s).replace(/[^0-9.-]/g, '')) || 0
  const el = [...document.querySelectorAll('[class*=figureLabel], [class*=termLabel]')]
    .find((e) => e.textContent.trim().toLowerCase() === want.toLowerCase())
  return num(el?.nextElementSibling?.textContent)
}, label)

const openAudit = async () => {
  const open = await page.locator('details[class*=audit][open]').count()
  if (open === 0) {
    await page.locator('[class*=auditSummary]').click()
    await page.waitForTimeout(400)
  }
}

await page.goto(`http://localhost:${PORT}/`)

// --- the app introduces itself --------------------------------------------
// A refactor once ate the wordmark's text node and left the tagline behind,
// which no other check would have noticed.
const brand = await page.locator('[class*=wordmark]').first().innerText()
check('the app says its name', /vee/i.test(brand), brand.replace(/\n/g, ' · '))

const intro = await page.locator('[class*=welcome]').first().innerText()
check('the welcome does not tie itself to one bank',
  !/bank of america|apple card|\bboa\b/i.test(intro), 'no institution named')

// --- the base case: one checking statement and one card statement ---------
console.log('\n--- one checking statement plus one card statement ---')
await page.setInputFiles('input[type=file]', [
  join(FIX, 'boa-checking-aug.csv'), join(FIX, 'apple-card-aug.csv'),
])
await page.waitForSelector('button[role=tab]', { timeout: 30000 })
await page.waitForTimeout(900)

const kicker = await page.locator('[class*=heroKicker]').first().innerText()
check('the app lands on a month, not on everything at once', /august 2026/i.test(kicker),
  kicker.replace(/\n/g, ' '))

const headline = await page.locator('[class*=heroLine]').first().innerText()
check('the headline is a sentence a person can read',
  /you kept .* of the .* that came in/i.test(headline.replace(/\n/g, ' ')),
  headline.replace(/\n/g, ' '))

const cameIn = await figure('Came in')
const wentOut = await figure('Went out')
const kept = await figure('Kept')
check('in minus out equals kept', Math.abs(cameIn - wentOut - kept) <= 1,
  `${cameIn} - ${wentOut} = ${cameIn - wentOut} vs ${kept}`)

const split = await page.locator('[class*=splitLede]').first().innerText()
check('the essentials split reads as a sentence', /% of what you spent/i.test(split),
  split.replace(/\n/g, ' '))

const committed = await page.locator('[class*=commitNote]').first().innerText().catch(() => '')
check('commitments are found from a single statement',
  /already spoken for/i.test(committed), committed.replace(/\n/g, ' '))

const liveDays = await page.locator('div[role=grid][aria-label="Spending by day"] button:not([disabled])').count()
check('the month shows as a calendar of days that cost something', liveDays > 0, `${liveDays} live days`)

const runway = await page.locator('[class*=runwaySlot]').innerText().catch(() => '')
check('the hero says when, not just how much',
  /what was left, day by day/i.test(runway) && /(stayed ahead|ran out on)/i.test(runway),
  runway.replace(/\n/g, ' · '))

const leftoverBadge = await page.locator('button[role=tab]:has-text("Setup") [class*=tabCount]').count()
check('a plain pair of statements categorises cleanly', leftoverBadge === 0,
  leftoverBadge === 0 ? 'nothing left uncategorised' : 'some merchants unplaced')

// --- add the rest, and check the month-level arithmetic -------------------
console.log('\n--- multi-source, multi-month ---')
await goTab('Setup')
await page.setInputFiles('input[type=file]', [
  'boa-checking.csv', 'boa-credit.csv', 'apple-card.csv', 'chase-credit-2026-07.csv',
  'boa-credit-aug.csv', 'chase-credit-2026-08.csv',
].map((f) => join(FIX, f)))
await page.waitForTimeout(1500)

await goTab('Spending')
await page.selectOption('#month', '')
await page.waitForTimeout(600)

const monthRows = await page.locator('table[class*=monthTable] tbody tr').count()
check('month table has one row per month', monthRows === 2, `rows=${monthRows}`)

const recon = await page.evaluate(() => {
  const num = (s) => Number.parseFloat(String(s).replace(/[^0-9.-]/g, '')) || 0
  return [...document.querySelectorAll('table[class*=monthTable] tbody tr')].map((tr) => {
    const tds = [...tr.querySelectorAll('td')]
    const cells = tds.slice(1, tds.length - 3).map((td) => num(td.textContent))
    return {
      month: tds[0].textContent.trim(),
      parts: cells.reduce((a, b) => a + b, 0),
      total: num(tds[tds.length - 3].textContent),
      income: num(tds[tds.length - 2].textContent),
    }
  })
})
for (const r of recon) {
  check(`${r.month}: sources sum to the month total`, Math.abs(r.parts - r.total) < 1.5,
    `parts=${r.parts.toFixed(2)} total=${r.total.toFixed(2)} income=${r.income}`)
}

const sumIn = (sectionText, cls) => page.evaluate(([want, c]) => {
  const num = (s) => Number.parseFloat(String(s).replace(/[^0-9.-]/g, '')) || 0
  const section = [...document.querySelectorAll('section')].find((el) => el.textContent.includes(want))
  return [...(section?.querySelectorAll(`[class*=${c}]`) ?? [])]
    .map((e) => num(e.textContent)).reduce((a, b) => a + b, 0)
}, [sectionText, cls])
const barsSum = await sumIn('Every category', 'barValue')
const donutSum = await sumIn('Share of spending', 'donutLegendValue')
check('bars and donut agree on the total', Math.abs(donutSum - barsSum) < 2,
  `bars=$${barsSum.toFixed(0)} donut=$${donutSum.toFixed(0)}`)

// --- employer salary detection -------------------------------------------
console.log('\n--- employer salary detection ---')
await goTab('Setup')
const empInput = page.locator('input[placeholder*="Synectmedia"]')
await empInput.scrollIntoViewIfNeeded()
await empInput.fill('SYNECTMEDIA')
await page.locator('button:has-text("Find my pay")').click()
await page.waitForTimeout(700)

const salaryCells = await page.locator('[class*=salaryCell]').allInnerTexts()
check('monthly salary is the median of complete months', Math.abs(money(salaryCells[0]) - 7400) < 1,
  salaryCells.map((s) => s.replace(/\n/g, ' ')).join(' || '))
check('per-paycheque figure is right', Math.abs(money(salaryCells[1]) - 3700) < 1,
  salaryCells[1].replace(/\n/g, ' '))

// --- inline categorisation, propagated by pattern -------------------------
console.log('\n--- categorise in the table, propagated by pattern ---')
await page.setInputFiles('input[type=file]', [join(FIX, 'chain-stores.csv')])
await page.waitForTimeout(1300)
const leftovers = page.locator('section:has-text("Sort out what is left")')
const elevenRow = leftovers.locator('tbody tr', { hasText: 'Eleven' }).first()
const offered = await elevenRow.locator('td[class*=also]').innerText()
check('the shared part of a chain name is offered', /ELEVEN/i.test(offered), offered.replace(/\n/g, ' '))
await elevenRow.locator('select').selectOption('Auto & Gas')
await page.waitForTimeout(700)
const applied = await page.locator('[class*=appliedRow]').first().innerText()
check('tagging one branch tags the whole chain', /3 transactions/.test(applied), applied.replace(/\n/g, ' '))
check('all three branches leave the list',
  (await leftovers.locator('tbody tr', { hasText: 'Eleven' }).count()) === 0)
check('an unrelated merchant is untouched',
  (await leftovers.locator('tbody tr', { hasText: 'Harbour' }).count()) === 1)

// --- the optional lookup, and what it may put on the wire ------------------
console.log('\n--- the optional online lookup ---')
await leftovers.locator('[class*=details] > summary').click()
await page.waitForTimeout(300)
const shownQueries = await page.locator('[class*=queryList] code').allInnerTexts()
check('the exact strings to be sent are shown up front', shownQueries.length >= 2, JSON.stringify(shownQueries))
check('no digits in anything queued to send', !shownQueries.join(' ').match(/\d/), shownQueries.join(', '))

await page.locator('[class*=confirmRow] input[type=checkbox]').check()
await page.locator('button:has-text("Look up")').first().click()
await page.waitForTimeout(4000)

check('lookup actually issued requests', wire.length > 0, `${wire.length} requests`)
const sentTerms = wire.map((u) => new URL(u).searchParams.get('search') ?? new URL(u).searchParams.get('srsearch') ?? '')
check('every outbound query is a bare name with no digits', sentTerms.every((t) => t && !/\d/.test(t)),
  sentTerms.join(' | '))
check('no amount, date or account leaked into any URL',
  !/140|76\.40|2026|chase|checking|account/i.test(wire.join(' ').replace(/wikidata\.org|wikipedia\.org/g, '')),
  wire[0] ?? '')
const resolved = await page.evaluate(() => {
  const cap = [...document.querySelectorAll('caption')].find((c) => /what the lookup/i.test(c.textContent))
  return cap ? cap.closest('table').querySelectorAll('tbody tr').length : 0
})
check('lookup results are reported back with their evidence', resolved > 0, `${resolved} results shown`)

// --- how the headline adds up ---------------------------------------------
console.log('\n--- reconciliation ---')
await goTab('Summary')
await openAudit()
const buckets = await page.evaluate(() => {
  const num = (s) => Number.parseFloat(String(s).replace(/[^0-9.-]/g, '')) || 0
  const rows = [...document.querySelectorAll('table caption')]
    .find((c) => /buckets/i.test(c.textContent))?.closest('table')
    ?.querySelectorAll('tbody tr') ?? []
  return [...rows].map((tr) => ({
    label: tr.querySelector('th').textContent.trim(),
    rows: num(tr.children[1].textContent),
    amount: num(tr.children[2].textContent),
  }))
})
check('every flow has a bucket', buckets.length === 5, buckets.map((b) => `${b.label}:${b.rows}`).join(' '))
const ledgerRows = await page.evaluate(() => {
  const cap = [...document.querySelectorAll('caption')].find((c) => /buckets/i.test(c.textContent))
  const m = /([\d,]+)\s+rows/.exec(cap?.textContent ?? '')
  return m ? Number(m[1].replace(/,/g, '')) : -1
})
check('the buckets account for every row', buckets.reduce((a, b) => a + b.rows, 0) === ledgerRows,
  `buckets=${buckets.reduce((a, b) => a + b.rows, 0)} ledger=${ledgerRows}`)

const spendBucket = buckets.find((b) => b.label === 'Spending')?.amount ?? 0
const refundBucket = buckets.find((b) => b.label === 'Refunds')?.amount ?? 0
const headlineSpend = await figure('Spending')
check('spending minus refunds is what the headline shows',
  Math.abs((spendBucket - refundBucket) - headlineSpend) < 2,
  `${spendBucket} - ${refundBucket} vs ${headlineSpend}`)

const paired = await page.locator('[class*=pairList] li:not([class*=suspect])').count()
check('card payments and transfers are matched up across accounts', paired > 0, `${paired} pairs`)

// --- PDF statements, and the double-count they used to cause --------------
console.log('\n--- PDF statements ---')
const spendBefore = await figure('Spending')
await goTab('Setup')
await page.setInputFiles('input[type=file]', [
  join(FIX, 'apple-card-statement.pdf'), join(FIX, 'boa-checking-statement.pdf'),
])
await page.waitForTimeout(2600)

const fileMeta = await page.locator('[class*=fileMeta]').allInnerTexts()
const folded = fileMeta.filter((t) => /duplicate/i.test(t))
check('the PDF import folds in rows the CSV already had', folded.length > 0, folded.join(' || '))

const reconTexts = await page.locator('[class*=recon]').allInnerTexts()
const matches = (reconTexts.join(' ').match(/matches/g) ?? []).length
check('PDF rows reconcile against the statements’ own totals', matches >= 3,
  `${matches} reconciliation checks passed`)

await goTab('Summary')
await openAudit()
const spendAfter = await figure('Spending')
console.log(`       spending before PDFs $${spendBefore} → after $${spendAfter}`)

await goTab('Setup')
await page.setInputFiles('input[type=file]', [
  join(FIX, 'apple-card-statement.pdf'), join(FIX, 'boa-checking-statement.pdf'),
])
await page.waitForTimeout(2600)
await goTab('Summary')
await openAudit()
check('re-importing a statement changes nothing',
  Math.abs((await figure('Spending')) - spendAfter) < 0.5, `$${spendAfter}`)

// --- layout ---------------------------------------------------------------
console.log('\n--- layout across tabs ---')
for (const width of [1400, 900, 390]) {
  await page.setViewportSize({ width, height: 1000 })
  for (const t of ['Summary', 'Spending', 'Setup']) {
    await goTab(t)
    const over = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (over !== 0) check(`no horizontal page scroll · ${t} @ ${width}px`, false, `${over}px`)
  }
  check(`no horizontal page scroll on any tab at ${width}px`, true)
}
await page.setViewportSize({ width: 1400, height: 1000 })

const heights = {}
for (const t of ['Summary', 'Spending', 'Setup']) {
  await goTab(t)
  heights[t] = await page.evaluate(() => document.documentElement.scrollHeight)
}
// Spending is the deliberate drill-down: six cards plus a 60-row table, so a
// few thousand pixels are inherent. The bound is here to catch a tab growing
// without limit, not to hold any page to an exact height.
check('no tab grows without limit', Math.max(...Object.values(heights)) < 12000,
  Object.entries(heights).map(([k, v]) => `${k}:${v}`).join(' '))

await goTab('Summary')
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' / '))
const disallowed = offOrigin.filter((u) =>
  !u.startsWith('https://www.wikidata.org') && !u.startsWith('https://en.wikipedia.org'))
check('no network requests beyond the two lookup hosts', disallowed.length === 0, disallowed.slice(0, 3).join(' / '))

await browser.close()
server.close()
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
