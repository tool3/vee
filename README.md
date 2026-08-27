<p align="center">
  <img src="public/icon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Vee</h1>

<p align="center"><strong>See where your money went, without an analyst sitting beside you.</strong></p>

Drop in last month's checking statement and last month's credit card statement. That's
it — Vee reads them and hands your month back to you in plain English.

No linking your bank. No sign-up. No upload. Your statements never leave your browser,
and you can prove it by turning your wifi off first.

---

## Your whole month, in one sentence and one bar

> ### You kept **$3,646** of the **$7,402** that came in.

Underneath that sentence is a single bar. Its full width is everything that arrived. The
coloured segments are where it went, biggest first. Whatever is left at the right is
what you kept.

That's the whole picture in one object. You never have to hold a percentage in your head
while you read a second chart — and if you spent more than came in, the bar simply keeps
going, past the line where the money ran out.

## And then it tells you *when*

A bar sorted by size can tell you **how much**. It can't tell you **when**.

So underneath it, your month runs forward a day at a time. Pay lands and the line jumps.
Spending pulls it back down. If it crosses zero, that crossing gets a date on it:

> **Ran out on Sep 14.**

*"You spent more than came in"* is a verdict. *"You ran out on the 14th"* is something
you can do something about next month.

## What you had to pay, and what you chose

Rent behaves nothing like a Tuesday night dinner, so Vee draws the line between them:

> **84%** of what you spent was on things you have to pay for.

Two columns, two totals, and the biggest few in each. It's the one cut that means
something when you don't have a budget — it separates the part of your month that was
decided for you from the part you actually chose.

## What's already spoken for

This is the number most people have never seen about themselves:

> **$2,768 a month**, committed before the month started.<br>
> **74%** of what you spent was already spoken for. The rest is the part you can move.

Vee finds what bills you on a rhythm — rent, power, insurance, the streaming service you
forgot about — and gives you the yearly figure too, because *$32.99* and *$396 a year*
are the same fact and only one of them changes minds.

It's careful about it. Three sightings with a steady gap and a steady amount counts as
**measured**. A single sighting of something that bills monthly by its nature counts as a
**guess**, and says "seen once" right there on the row. A fortnightly grocery run is a
habit, not a subscription, and Vee won't pretend otherwise.

## When the money actually went

Your month as a calendar, each day shaded by what it cost. Rent on the 1st, a quiet
fortnight, then a weekend that cost as much as the fortnight — a shape that's invisible
in a pie chart and obvious here. Hover a day to see it, click it to see the receipts.

## What changed since last month

Import a second month and Vee ranks what moved, biggest first:

> Travel **−$1,039** · $1,867 → $828<br>
> Entertainment **+$148** · $0 → $148

That's usually the real question behind *"why was this month so expensive?"*

## It sorts your merchants out for you

Vee knows about 1,700 merchants out of the box, and it can read the mess your bank
actually prints — `SQ *JOE COFFEE BROOKLYN NY`, `CHECKCARD 0802 TRADER JOES #512`,
`AMZN MKTP US*RT4G82L02`. A typical pair of statements lands with nothing left over.

When something *is* left over, fixing it takes one click. Tag `ELEVEN FORT MYERS` as
Auto & Gas and `ELEVEN ORLANDO` and `ELEVEN TAMPA` come along with it — Vee works out
what the names have in common, and shows you what it's about to catch **before** you
pick. Too broad? Narrow it. Wrong? Undo it.

## Every number can be taken apart

There's a quiet link under the headline called **How this adds up**, and it does exactly
that. Every row you imported, in exactly one bucket, each saying plainly whether it
counted and why.

It's there because a total nobody can check is a total nobody should believe. So Vee
shows its work: what it left out, what it folded together as a duplicate, and — when it
suspects two rows are the same money but isn't sure — it tells you and lets *you*
decide. It never quietly decides for you.

Uncategorised transactions are counted in full, and the panel says so. Not having a name
for something doesn't make it free.

---

## Nothing leaves your browser

Not a promise. A property. There's no server to send anything to.

| | Where it lives | Default |
|---|---|---|
| Your statements, amounts, dates, account numbers | your machine, nowhere else | **always** |
| Rules, account names, corrections | this browser's local storage | on |
| The transactions themselves | this browser's local storage | **off** — a reload clears them |
| Merchant names | Wikidata / Wikipedia | only if you press the button |

One optional feature touches the network: looking up a merchant Vee doesn't recognise.
It's off until you press a button, it shows you the exact words it would send before it
sends them, and it refuses to send anything with a digit in it. The test suite asserts
that importing statements produces **no outbound requests at all**.

Open your network tab and watch. That's rather the point.

## Try it

```bash
npm install
npm run dev          # http://localhost:5173
```

Then drop a statement in. There are sample ones in `tests/fixtures/` if you'd rather
kick the tyres before handing over anything real.

```bash
npm run build        # → dist/
npm test             # parsers, arithmetic, categorisation, colour contrast
npm run verify       # drives the built app in a real browser against sample statements
```

Deploying is `vercel` and nothing else — no environment variables, no backend, no
database. It's a static site. Consider password-protecting it anyway; a public URL is a
public URL, even for a site that stores nothing.

## Getting your statements

| Account | Where |
|---|---|
| **BoA checking or card** | Sign in → the account → **Download** above the transaction list → *Microsoft Excel format (.csv)* |
| **Apple Card** | iPhone → Wallet → Apple Card → **Card Balance** → tap a month under *Statements* → **Export Transactions** |
| **Anyone else** | Chase, Amex, Citi, Discover and Capital One all export CSV from their transaction lists. Vee matches the columns by name. |

Monthly **PDF** statements work too. Prefer the CSV where you have the choice — a PDF is
a layout rather than data, so reading one is approximate. Vee marks every PDF-derived row
so you can spot it, and checks what it read against the statement's own printed totals.

Import the CSV *or* the PDF for a given month — and if you do both by accident, Vee
notices and still counts each transaction once.

## Where it's honest about its limits

- Money arriving in a checking account is assumed to be income. That's a guess, and it's
  labelled as one. Tell Vee your employer's name and it separates your actual salary from
  everything else that happened to land.
- One statement can't show a rhythm, so anything inferred from a single sighting says
  "seen once" rather than pretending to have measured it.
- OFX/QFX isn't supported. Use CSV.
- Scanned PDFs have no text in them, so they're turned away with an explanation rather
  than parsed into nonsense.

---

Curious how any of it works? → **[docs/how-it-works.md](docs/how-it-works.md)**
