# Vee

**Visual Expense Explorer.** An offline expense analyzer for **Bank of America** and
**Apple Card** (plus most other banks and cards via generic column matching). Drop your
statement exports in, get spending by category, which account the money actually left
from, and what share of your income — or specifically your salary — you spent.

It is built for someone trying to get a bearing on their own money, not for an
analyst. **The base case is one checking statement and one credit card statement.**
Drop those two files in and you land on a summary of that month: where the money
went, what you had to pay versus what you chose, what is already committed before
the month starts, when in the month it went, and what changed since last month.
Every headline number can be taken apart on the spot — see **How this adds up**.

**Everything runs in the browser.** There is no server, no API, and no analytics. The
deployed build ships a Content-Security-Policy of `connect-src 'self'`, so the page is
not permitted to make a network request even if a dependency tried to. You can load it,
disconnect from the network, and it still works.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # -> dist/
npm run preview    # serve the production build locally
npm test           # parser + analytics unit tests (46)
npm run verify     # drive the built app in a real browser against the fixtures
```

## Deploying to Vercel

```bash
npm i -g vercel
vercel
```

`vercel.json` sets the framework preset, the output directory, and the security
headers. Nothing else is needed — there are no environment variables and no server
functions, because there is no backend.

Because it is a purely static site, consider deploying it **private** (Vercel
password protection or a preview-only deployment). The app stores no data server
side, but a public URL is a public URL.

## Getting your exports

| Account | Where | Format |
|---|---|---|
| **BoA checking** | Sign in → Accounts → the account → **Download** above the transaction list → *Microsoft Excel format (.csv)* | CSV |
| **BoA credit card** | Same flow from the card's page | CSV |
| **Apple Card** | iPhone → Wallet → Apple Card → **Card Balance** → tap a month under *Statements* → **Export Transactions** | CSV |
| **Anything else** | Chase, Amex, Citi, Discover, Capital One all export CSV from their transaction lists | CSV |

Monthly **PDF** statements work too, for BoA and Apple Card. Prefer CSV where you have
the choice — see *PDF caveats* below.

## The views

Three tabs. A month is always in focus — the picker sits in the header, and the
app opens on whichever month your import was actually about.

| Tab | Answers |
|---|---|
| **Summary** | The executive read of one month. The income bar, the essentials split, the spending calendar, what's committed, what changed, where it went most — and **How this adds up**, which shows every row and what it did to the total. |
| **Spending** | The drill-down: every category, every merchant, every month, category × account, and the full transaction table with inline category fixes. |
| **Setup** | Leftovers to categorise, files, accounts, employer, rules, privacy. |

### The income bar

The hero is one bar. Its full width is everything that came in; the segments are
where it went, largest first; whatever is left at the right is what you kept. One
object answers both questions a person actually has — *how did I do* and *where did
it go* — without asking them to hold a percentage in their head while reading a
second chart. When spending ran past income the bar keeps going and a marked line
shows where the money ran out.

### What's already spoken for

The number that makes a month legible: how much of it was committed before it
began. Rent, the power bill, the insurance premium and the subscriptions, summed
and expressed as a share of the month — *"74% of what you spent was already spoken
for. The rest is the part you can actually move."*

Detection is graded, and the grades are never mixed:

- **observed** — the rhythm was measured across charges. Three sightings with a
  consistent gap and a stable amount, or two when the category bills monthly by its
  nature (subscriptions, utilities, insurance, rent, tuition).
- **likely** — seen once, in a category that bills monthly by its nature. One
  statement cannot show a rhythm, and rent is the largest committed thing most
  people have, so leaving it out would make the figure useless in exactly the common
  case. These say "seen once" wherever they appear.

A fortnightly grocery run is a habit, not a plan: categories like Groceries and
Dining are admitted only when the charge is identical every time, which is what a
real meal-kit plan looks like. A one-off trip to the hardware store is not a housing
commitment, so a lone Housing charge has to look like rent rather than a shop.

### The runway

The bar answers *where*; it is ordered by size, so it cannot answer *when*. Under it
the month runs forward one day at a time: pay lands and the line jumps, spending pulls
it back down, and if it crosses zero that crossing is the day the month stopped being
affordable — *"Ran out on Sep 14."*

Above zero the line is green and below it is red, each clipped to its own side so the
crossing is unmistakable. Transfers and card payments are left out, because they move
money without spending it. A month that opens in the red because pay lands on the 3rd
has not "run out" on the 1st, so the crossing is only looked for after money has
actually arrived.

The two markers on the hero are deliberately different questions: the line on the bar
marks **how much** came in, and the dashed line on the runway marks **when** it ran
out. Labelling both "ran out here" at different x-positions would be two answers to
one question.

The plot is stretched to the card width (`preserveAspectRatio="none"`), which turns any
circle drawn inside it into an ellipse. The hover marker therefore sits *outside* that
coordinate system as an absolutely-positioned element in per cent, so it stays perfectly
round at every width.

### The spending calendar

The month as a grid of days, shaded by what each one cost. Rent on the 1st, a quiet
fortnight, then a weekend that cost as much as the fortnight — a pattern that is
invisible in a category chart and obvious here. Shading is by **rank**, not amount,
because one enormous day would otherwise flatten every other day to the same pale
square.

The **compare** view is the one most worth knowing about: it shows what actually
changed, largest movement first — "Travel −$1,039, $1,867 → $828" — which is usually
the question behind "why was this month expensive".

## How categorisation works

Three tiers, in order, and the first two never touch the network:

1. **Rules** — ~90 built-in patterns, plus any you write. Yours are checked first, so
   adding one always wins.
2. **The offline dictionary** — 600+ brand names covering the abbreviations banks
   actually print (`WHOLEFDS`, `AMZN MKTP`, `CHECKCARD 0802 …`), then business-type
   shapes for the long tail of local places: anything ending `PIZZERIA`, `DENTAL`,
   `BREWING`, `AIRWAYS`, `SELF STORAGE` is placed without knowing the brand. The same
   dictionary folds spelling variants onto one name, so "DELTA AIR LINES ATLANTA" and
   "Delta Air Lines" are one merchant rather than two.
3. **An optional online lookup** — see below. Off by default, and usually needed for
   only a handful of local businesses.

### The optional online lookup

Under **Setup → Categorise the leftovers**. It is the only feature in the app that
touches the network, and it does nothing until you tick a box and press a button.

**What is sent:** one scrubbed merchant name per unknown merchant — `lucali`,
`meridian`. That is the entire payload.

**What is never sent:** amounts, dates, account or card numbers, reference numbers,
balances, your name, or how many transactions there were. Every digit is stripped
before the request is built, and a query that still contains one is refused rather
than sent. The UI lists the exact strings before anything leaves the page.

**Why not Google:** a web page cannot call Google Search — no CORS headers, and the
paid API needs a key that would have to ship in the bundle where anyone could take it.
Wikidata and Wikipedia serve CORS-enabled, key-free, anonymous endpoints, which is
what makes a client-side lookup possible at all. Requests go without cookies, without
credentials and without a referrer. The category is inferred from the description the
encyclopedia returns ("Italian restaurant in Brooklyn" → Dining) and the sentence it
came from is shown next to the result so you can judge it. Results are cached, so a
name is looked up once however many rows it appears on.

`vercel.json` restricts the page to `connect-src 'self' https://www.wikidata.org
https://en.wikipedia.org`. Those two hosts are the only off-origin destinations the
browser will permit, whatever the code tries.

## What it actually computes

The one thing that makes this different from a spreadsheet sum: **it refuses to count
the same dollar twice.**

- A **credit card payment** from checking is not spending. The purchases it settles were
  already counted on the card. Both legs of the payment — the debit from checking and
  the credit landing on the card — are classified `card_payment` and excluded.
- A **transfer** to savings is not spending. Also excluded.
- A **refund** reduces the category it came from rather than counting as income.
- Every parser normalises amounts so **positive always means money left you**, whatever
  sign convention the institution used. BoA prints purchases negative; Apple prints them
  positive. This is the single invariant the whole app rests on.
- Re-importing an overlapping statement period is a no-op, and so is importing the
  **PDF and the CSV of the same statement**. See *Counting each transaction once* below.

### Counting each transaction once

Two jobs that look alike but pull in opposite directions.

*Within one file*, two rows that look identical are usually two real purchases — the
same coffee twice on one morning. Both survive: the repeat gets an occurrence suffix on
its id instead of colliding with the first and vanishing.

*Across files*, the same transaction can arrive worded differently. A PDF statement
prints `TRADER JOES #518` where the CSV prints `CHECKCARD 0801 TRADER JOE'S #518
BROOKLYN NY` — same account, same amount, same day, but no shared id, so an exact-match
check misses it and every row counts twice. Those are matched on shape: same account and
cent, dates within four days, and wording that agrees (one descriptor contained in the
other, or enough token overlap — the bar rises as the dates drift apart, because two
same-priced visits to one merchant in a week are real). The CSV row wins over the PDF
row, since it carries the full descriptor every rule matches on. Everything folded in
this way is listed under **How this adds up**.

### Finding a card payment the wording does not admit to

A card payment leaves checking and lands on the card, and both legs must be excluded.
Recognising the descriptor is not enough — a bank writes the outbound leg however it
likes (`SYNCHRONY BANK CC PYMT`, `ACH DEBIT ONLINE PMT`, a bare reference number). Miss
it and the payment counts as spending *on top of* the purchases it paid for, which is
how a month ends up costing twice what came in.

The card side is the reliable one: an issuer always marks its own payment credit. So the
confidently-identified leg anchors the pair, and its counterpart is found by amount and
date across accounts, with no descriptor matching involved. Same for transfers between
your own accounts.

Pairs where **neither** side was identified are reported, never applied. Two unrelated
transactions can share an amount, and quietly deciding they are the same money is the
kind of guess that makes a total untrustworthy — so they appear under *Possibly the same
money, twice* with a button, and nothing changes until you press it.

### How this adds up

The disclosure under the Overview headline is the audit trail:

- the equation — money in, minus spending, equals what you kept
- every row in exactly one bucket, each saying plainly whether it counted
- **uncategorised rows are counted in full**, and the panel says so: not having a name
  for something does not make it free
- deposits that matched no employer, flagged as counted-but-guessed
- each account's charges against the payments made toward them, so a card whose
  payments are missing from the import shows up as a large `Unsettled` figure
- what was folded in as a duplicate, and what pairs were matched across accounts

### Income and salary

By default, money arriving in a checking account is income. That is a guess, and it is
labelled as one.

Name your employer in **Your income** and every deposit matching it is tagged as salary.
From that you get a real monthly figure — the **median of complete months**, not the
mean, because a clipped first statement period or a three-paycheque month would
otherwise skew it — plus the per-paycheque amount and an inferred cadence (monthly,
twice a month, every two weeks). The headline ratio can then be measured against salary
instead of against every dollar that happened to land in the account, which is usually
the more useful question.

Partial name matching works: `Synect` matches `SYNECTMEDIA DES:PAYROLL ID:… INDN:…`.
An employer rule only fires on money coming *in* — paying an invoice to a company that
shares your employer's name stays classified as spending.

### Month-level analysis

The **Month by month, by source** table gives one row per calendar month: spend broken
out per account, that month's income, and that month's own ratio. Click a month to scope
every chart above it to that month. Months the imported statements don't fully cover are
flagged `partial`, so a half-imported month doesn't read as a frugal one.

## Categorisation

Four layers, in order: your own rules, then the issuer's row type, then a bundled
dictionary of ~1,700 merchant names, then the issuer's own category column, then
business-type shapes in the name ("… PIZZERIA", "… DENTAL"), then the optional
online lookup, then Uncategorized.

Descriptors are cleaned before any of that runs. Processors staple their own marker
to the front (`SQ *`, `TST*`, `STRIPE:`, `PAYPAL*`, `CHECKCARD 0802`) and banks
staple store numbers, state codes, ZIPs and phone numbers to the back. The suffix
strippers run repeatedly, because removing a trailing state code exposes the store
number that was sitting behind it and one pass would leave it there.

Your rules are checked **before** the built-in ones, so adding one always wins. Plain
text matches anywhere in the description, case-insensitively; wrap in slashes for a
regex (`/^AMZN\s+MKTP/i`). Per-row corrections in the transaction table stick to that
row. Rules, account names, employers and corrections persist in this browser's local
storage.

### One correction settles the chain

Setting a category on the **Transactions** tab does not tag one row, it writes a rule —
and the rule is built from what that merchant has in common with the others still
waiting. Filing `ELEVEN FORT MYERS` under Auto & Gas files `ELEVEN ORLANDO` and
`ELEVEN TAMPA` with it.

The shared part is found by scoring every one-to-three-token run in the name against the
other unsettled names: the run that settles the most of them wins, and among ties the
longer, more specific run wins. Store numbers, trailing state codes and descriptor noise
(`CHECKCARD 0801`, `SQ *`, `LLC`) are stripped first. The table shows what a pick would
cover *before* you make it, and afterwards a strip says exactly how many transactions
moved, with **Too broad** to narrow the rule to that merchant alone and **Undo** to drop
it. `Apply to all` on any transaction row does the same thing from the ledger.

## PDF caveats

A PDF statement is a layout, not data. Text is extracted with `pdfjs`, lines are
reconstructed from glyph positions, and per-institution line shapes are matched. It
works, and it is approximate:

- Every PDF-derived row is marked `PDF` in the table so you can spot it.
- The parser scrapes the statement's own stated totals (*total purchases*, *total
  withdrawals*, *total deposits*) and shows them next to what it read, under **Imported
  files**. If those two numbers match, the parse is sound. If they don't, the difference
  is shown in red.
- Scanned/image PDFs have no text layer and are rejected with an explanation rather than
  parsed into nonsense.

## Privacy and storage

| What | Stored where | Default |
|---|---|---|
| Rules, account names, employers, corrections, lookup results | this browser's local storage | on |
| The transaction ledger | this browser's local storage | **off** — reload clears it |
| Your statements, amounts, dates, account numbers | anywhere off your machine | **never** |
| Merchant names | Wikidata / Wikipedia | only when you press the lookup button |

`npm run verify` asserts that importing statements produces **no off-origin requests
at all**, and that once the lookup is deliberately triggered, every outbound URL
carries a bare merchant name with no digits in it. You can confirm the same thing
with the browser's network tab open.

## The mark

`public/icon.svg` is the glyph, `public/favicon.svg` the same mark on a tile.
`public/icon-legacy.svg` is the first version, kept for reference.

It went through three drafts, and the first two were wrong in instructive ways. The
first drew a V and laid a circle on top of it — two ideas arguing. The second drew two
overlapping arms in two colours, and the round cap of one sat on top of the other, so
the vertex read as a tick rather than a V.

The mark is now a **single path** with a rounded join, which makes the fold exactly
symmetric by construction, and the two tones come from a gradient across it rather than
from two overlapping shapes. Arms are symmetric about x=16 on a 32 grid; because round
caps extend past their control points, the drawn extents are x 4.65–27.35 and
y 5.69–26.10, so the mark is placed to be *optically* centred rather than centred on the
numbers in the path.

The favicon carries its own ground, because a bare glyph loses its arms at 16px. Its
tile is a superellipse rather than a rounded rectangle — the curvature runs continuously
into the straight edges instead of meeting them at a tangent break.

## Accessibility

Contrast is a property of the token file rather than of a screenshot, so it is checked
there. `tests/contrast.test.ts` walks every foreground the interface paints against
every surface it is painted on, in both themes, and holds them to WCAG 2.2 — 4.5:1 for
body text, 3:1 for graphics that carry meaning. It also holds the category ramp to a
minimum lightness separation between neighbours, because the hero bar sets those
colours touching and two colours of the same lightness read as one block.

A foreground painted **on** a colour is a token (`--on-accent`, `--on-alert`,
`--cal-N-fg`) rather than a hardcoded white, because which end of a ramp is the dark
end flips between light and dark themes — white on the dark theme's accent was 2.2:1
until the test caught it.

## Design notes

Charts follow a validated palette: worst adjacent colourblind ΔE 9.1 light / 8.4 dark,
worst normal-vision ΔE 19.6 / 19.3 (OKLab ×100), checked with a validator rather than
by eye. Account colours follow the *entity*, not its rank, so filtering a source out
never repaints the survivors. Category bars are one colour because they are one
series — a darker-where-bigger ramp on nominal categories would double-encode bar
length as hue. The donut caps at six slices plus a folded remainder, because past that
adjacent slices blur, and every slice is labelled with its value beside the chart.
The compare view uses a warm/cool diverging pair around a neutral centre. Every chart
has a table twin, so nothing is conveyed by colour alone. Light and dark are
separately stepped, not flipped.

## Layout

```
src/
  types.ts              the canonical Txn / Account / Rule model
  lib/                  money, date and hashing primitives
  parsers/
    table.ts            CSV -> rectangular table, header discovery under a preamble
    rowParsers.ts       BoA checking, BoA card, Apple Card, named-columns, generic
    dedupe.ts           per-file occurrence ids, cross-file near-duplicate matching
    pdf.ts              pdfjs text extraction + per-institution line shapes
    sheet.ts            xlsx via SheetJS (dynamically imported)
  categorize/
    categories.ts       the bucket set
    rules.ts            ~90 built-in merchant rules
    lexicon.ts          600+ brand dictionary, business-type shapes, name folding
    pattern.ts          deriving a rule from what sibling merchant names share
    online.ts           the opt-in lookup: scrubbing, safety gate, description mapping
    engine.ts           the classification order
  analytics/
    aggregate.ts        totals, categories, funding split, months, salary profile
    summary.ts          the executive read of one month: slices, days, movers
    recurring.ts        what bills on a rhythm, and what a year of it costs
    pairing.ts          card payments and transfers matched across accounts
    reconcile.ts        the audit trail behind every headline number
  state/                the ledger hook and guarded localStorage
  components/           charts, tables, panels
tests/
  parsers.test.ts       parsers, analytics, salary, month-level rollups
  categorize.test.ts    the dictionary, name folding, and what the lookup may send
  reconcile.test.ts     duplicate folding, transfer pairing, axis containment
  pattern.test.ts       deriving a chain rule from one branch
  summary.test.ts       the month summary, and what counts as recurring
  coverage.test.ts      what the dictionary places, and what it must not swallow
  fixtures/             BoA / Apple / Chase CSVs and two generated PDF statements
scripts/verify.mjs      browser-level end-to-end assertions
```

## Known limits

- **OFX/QFX is not supported.** Use CSV.
- `xlsx@0.18.5` from npm has known advisories. It is only reached when you drop a
  spreadsheet, and it never touches the network, but if you want the patched build:
  `npm i https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. The import in
  `src/parsers/sheet.ts` is unchanged.
- Multi-month exports from the same external card are keyed by a normalised filename
  stem. If two months still land as separate accounts, merge them under **Accounts**.
- An external card is guessed to be a credit account from telltale rows
  ("payment - thank you", "interest charge"). Check the type under **Accounts** — it
  decides whether money coming in counts as income or as a refund.
