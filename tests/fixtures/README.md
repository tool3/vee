# Fixtures

Synthetic data in the **real export shapes**, including the quirks that break naive
parsers. No real financial data.

| File | Exercises |
|---|---|
| `boa-checking.csv`, `boa-checking-aug.csv` | the summary preamble above the real header; debits negative; `CHECKCARD 0802 …` prefixes; ACH `DES:PAYROLL` descriptors; a savings transfer and two card payments that must not count as spend |
| `boa-credit.csv`, `boa-credit-aug.csv` | `Posted Date / Reference Number / Payee / Address / Amount`; purchases negative; `PAYMENT - THANK YOU`; an Amazon credit that is a refund, not income |
| `apple-card.csv`, `apple-card-aug.csv` | purchases **positive**; the `Type` column marking Payment and Refund; Apple's own `Category` column |
| `chase-credit-2026-07.csv`, `chase-credit-2026-08.csv` | an institution with no dedicated parser: column-synonym matching, sign inference, credit-vs-checking inference, and two monthly files that must key to one account |
| `apple-card-statement.pdf`, `boa-checking-statement.pdf` | PDF text extraction, `MM/DD` dates with no year, section headings that carry the sign, and stated totals for reconciliation |

The two PDFs were produced by rendering statement-shaped HTML to PDF, so they have a
real text layer laid out in columns — the same problem a bank's PDF poses.
