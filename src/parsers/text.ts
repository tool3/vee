/** Description -> readable merchant name. Best effort, never destructive:
 *  the raw description is always kept on the txn. */

/**
 * Card networks and payment processors staple their own marker to the front of
 * a descriptor. Stripping them is what turns "SQ *JOE COFFEE BROOKLYN NY" into
 * a merchant a dictionary can recognise.
 */
const NOISE_PREFIX = [
  /^CHECKCARD\s+\d{4}\s+/i,
  /^PURCHASE\s+\d{4}\s+/i,
  /^POS\s+(DEBIT|PURCHASE|WITHDRAWAL)\s+/i,
  /^DEBIT\s+CARD\s+(PURCHASE|PAYMENT)\s+/i,
  /^(RECURRING|MOBILE|ONLINE)\s+(CHECKCARD|PAYMENT|PURCHASE)\s+\d{0,4}\s*/i,
  /^PENDING\s+/i,
  /^VISA\s+(DDA\s+)?(PUR|PURCHASE)\s*/i,
  /^(SQ|TST|PY|SP|PP|IN|EB|WL|DD|ABC|GO|LS|MB|CKE|TF)\s*\*\s*/i,
  /^PAYPAL\s*\*\s*/i,
  /^ACI\s*\*\s*/i,
  /^(STRIPE|SHOPIFY|TOAST|CLOVER|SUMUP|IZETTLE)\s*[*:]\s*/i,
  /^AMZN\s+MKTP\s+(US|CA|UK)\*?/i,
  /^(APLPAY|APPLE\s*PAY|GOOGLE\s*PAY|SAMSUNG\s*PAY)\s+/i,
]

const NOISE_SUFFIX = [
  /\s+\d{15,}\s*$/,                     // long reference numbers
  /\s+#\d+\s*$/,                         // "#512" store numbers
  /\s+\d{4,}\s*$/,                      // bare store or terminal numbers
  /\s+[A-Z]{2}\s*$/,                    // trailing state code
  /\s+\d{3}-?\d{3}-?\d{4}\s*$/,         // phone numbers
  /\s+(?:HTTPSWWW|WWW)\.\S+\s*$/i,
  /\s+(?:\.COM|\.NET|\.ORG|\.CO)\s*$/i,
  /\s+(?:USA?|CAN?|GBR?)\s*$/i,          // trailing country code
  /\s+[A-Z]{2}\s+\d{5}(-\d{4})?\s*$/,   // state + ZIP
  /\s+\d{2}\/\d{2}\s*$/,                // a trailing date
]

/** ACH descriptors: "ACME CORP DES:PAYROLL ID:123 INDN:TAL H CO ID:xxx PPD" */
const ACH_TAIL = /\s+(DES:|ID:|INDN:|CO\s+ID:|CCD|PPD|WEB\b|TEL\b).*$/i

export function cleanMerchant(raw: string): string {
  let s = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return ''

  const achName = /^(.+?)\s+DES:/i.exec(s)
  if (achName?.[1]) return titleCase(achName[1].trim())

  s = s.replace(ACH_TAIL, '')
  for (const re of NOISE_PREFIX) s = s.replace(re, '')
  // Repeatedly: stripping the trailing state code exposes the store number
  // that was sitting behind it, and one pass would leave it there.
  for (let pass = 0; pass < 4; pass++) {
    const before = s
    for (const re of NOISE_SUFFIX) s = s.replace(re, '')
    if (s === before) break
  }
  s = s.replace(/\s{2,}/g, ' ').trim()
  return titleCase(s) || titleCase(raw.trim())
}

const KEEP_UPPER = new Set([
  'ATM','USA','US','NY','NJ','CA','TX','LLC','INC','CO','ID','IRS','MTA','DMV',
  'HBO','CVS','AMC','TSA','NYC','SF','UK','EU','AT&T','BP','H&M','B&H','TV',
])

function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w) => {
      if (!w) return w
      const bare = w.replace(/[^A-Za-z&]/g, '')
      if (KEEP_UPPER.has(bare.toUpperCase()) && bare.length <= 4) return w.toUpperCase()
      if (/\d/.test(w)) return w
      if (w.length <= 2) return w.toUpperCase()
      return w[0]!.toUpperCase() + w.slice(1).toLowerCase()
    })
    .join(' ')
}
