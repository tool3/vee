import type { Rule } from '../types'

const r = (
  pattern: string,
  category: string,
  flow?: Rule['flow'],
): Omit<Rule, 'id' | 'enabled' | 'builtin'> => ({ pattern, category, ...(flow ? { flow } : {}) })

/**
 * Order matters: the FIRST match wins, so the flow-forcing rules
 * (transfers, card payments, income) must come before merchant rules.
 * A payment to a card is not "shopping" no matter what else the line says.
 */
const RAW: Omit<Rule, 'id' | 'enabled' | 'builtin'>[] = [
  // ---- Card payments (never counted as spend) -----------------------------
  r('/payment\\s*-?\\s*thank\\s*you/i', 'Card Payments', 'card_payment'),
  r('/\\bpayment\\s+received\\b/i', 'Card Payments', 'card_payment'),
  r('/bank\\s*of\\s*america\\s+credit\\s+card/i', 'Card Payments', 'card_payment'),
  r('/\\bBA\\s+ELECTRONIC\\s+PAYMENT\\b/i', 'Card Payments', 'card_payment'),
  r('/\\bAPPLECARD\\b.*\\bPAYMENT\\b/i', 'Card Payments', 'card_payment'),
  r('/GOLDMAN\\s*SACHS.*(PAYMENT|APPLE)/i', 'Card Payments', 'card_payment'),
  r('/\\bACI\\*?\\s*APPLE\\s*CARD\\b/i', 'Card Payments', 'card_payment'),
  r('/(CHASE|AMEX|AMERICAN\\s+EXPRESS|CITI|CAPITAL\\s*ONE|DISCOVER|BARCLAY|WELLS\\s*FARGO)\\s*(CARD)?.*\\b(PAYMENT|PMT|PYMT|EPAY|AUTOPAY)\\b/i', 'Card Payments', 'card_payment'),
  r('/\\bCRD\\s*PYMT\\b/i', 'Card Payments', 'card_payment'),
  r('/\\b(CREDIT\\s*CARD|CC|CARD)\\s*(PAYMENT|PYMT|PMT|EPAY|E-?PAYMENT|AUTOPAY)\\b/i', 'Card Payments', 'card_payment'),
  r('/\\b(SYNCHRONY|COMENITY|BREAD\\s*FINANCIAL|GS\\s*BANK|GOLDMAN\\s*SACHS|USAA|NAVY\\s*FEDERAL|PENFED|SCHWAB|ALLY)\\b.*\\b(CARD|CC|PYMT|PMT|PAYMENT|EPAY)\\b/i', 'Card Payments', 'card_payment'),
  r('/\\bAMEX\\b.*\\b(EPAYMENT|ACH\\s*PMT|PAYMENT)\\b/i', 'Card Payments', 'card_payment'),
  r('/\\bDES:\\s*(CREDIT\\s*CRD|CC\\s*PYMT|EPAYMENT|ACH\\s*PMT|CARDPYMT)\\b/i', 'Card Payments', 'card_payment'),

  // ---- Internal transfers (never counted as spend) ------------------------
  r('/ONLINE\\s+BANKING\\s+TRANSFER/i', 'Transfers', 'transfer'),
  r('/\\bTRANSFER\\s+(TO|FROM)\\b/i', 'Transfers', 'transfer'),
  r('/\\bAGREEMENT\\s+TRANSFER\\b/i', 'Transfers', 'transfer'),
  r('/KEEP\\s+THE\\s+CHANGE/i', 'Transfers', 'transfer'),
  r('/\\bAPPLE\\s+SAVINGS\\b/i', 'Transfers', 'transfer'),
  r('/\\b(SAVINGS|SAV)\\s+(DEPOSIT|TRANSFER)\\b/i', 'Transfers', 'transfer'),
  r('/\\bWIRE\\s+TRANSFER\\s+TO\\s+OWN\\b/i', 'Transfers', 'transfer'),
  r('/\\b(ONLINE|MOBILE|INTERNAL|SCHEDULED)\\s+(BANKING\\s+)?TRANSFER\\b/i', 'Transfers', 'transfer'),
  r('/\\bBKOFAMERICA\\b.*\\bTRANSFER\\b/i', 'Transfers', 'transfer'),
  r('/\\bXFER\\b/i', 'Transfers', 'transfer'),

  // ---- Income ------------------------------------------------------------
  r('/\\bDES:\\s*PAYROLL\\b/i', 'Income', 'income'),
  r('/\\bPAYROLL\\b/i', 'Income', 'income'),
  r('/\\bDIRECT\\s*DEP(OSIT)?\\b/i', 'Income', 'income'),
  r('/\\bDIR\\s*DEP\\b/i', 'Income', 'income'),
  r('/\\bINTEREST\\s+(EARNED|PAID|CREDIT)\\b/i', 'Income', 'income'),
  r('/\\bDIVIDEND\\b/i', 'Income', 'income'),
  r('/\\bIRS\\s+TREAS\\s+310\\b/i', 'Income', 'income'),
  r('/\\bTAX\\s*REF\\b/i', 'Income', 'income'),
  r('/\\bCASH\\s*BACK\\s*(REWARD|BONUS)\\b/i', 'Income', 'income'),
  r('/\\bDAILY\\s+CASH\\b/i', 'Income', 'income'),

  // ---- Housing -----------------------------------------------------------
  r('/\\b(RENT|LEASE)\\s+(PAYMENT|PMT)\\b|\\bMONTHLY\\s+RENT\\b|\\bRENT\\s*$/i', 'Housing'),
  r('/\\bMORTGAGE\\b/i', 'Housing'),
  r('/\\bHOA\\b/i', 'Housing'),
  r('/\\b(PROPERTY|REAL\\s*ESTATE)\\s*TAX/i', 'Taxes'),
  r('home depot', 'Housing'),
  r('lowes', 'Housing'),
  r('ikea', 'Housing'),
  r('wayfair', 'Housing'),

  // ---- Utilities ---------------------------------------------------------
  r('/\\bCON\\s*ED(ISON)?\\b/i', 'Utilities'),
  r('/\\b(NATIONAL\\s+GRID|PSEG|PG&E|DUKE\\s+ENERGY|DOMINION\\s+ENERGY)\\b/i', 'Utilities'),
  r('/\\b(WATER|SEWER)\\s*(DEPT|BILL|UTIL)/i', 'Utilities'),
  r('verizon', 'Utilities'),
  r('t-mobile', 'Utilities'),
  r('tmobile', 'Utilities'),
  r('at&t', 'Utilities'),
  r('spectrum', 'Utilities'),
  r('comcast', 'Utilities'),
  r('xfinity', 'Utilities'),
  r('optimum', 'Utilities'),

  // ---- Groceries ---------------------------------------------------------
  r('whole foods', 'Groceries'),
  r('/\\bWHOLEFDS?\\b/i', 'Groceries'),   // BoA prints Whole Foods as WHOLEFDS
  r('/\\bWM\\s+SUPERCENTER\\b|WAL-?MART/i', 'Shopping'),
  r('trader joe', 'Groceries'),
  r('safeway', 'Groceries'),
  r('kroger', 'Groceries'),
  r('publix', 'Groceries'),
  r('wegmans', 'Groceries'),
  r('aldi', 'Groceries'),
  r('h mart', 'Groceries'),
  r('stop & shop', 'Groceries'),
  r('/\\bSHOPRITE\\b/i', 'Groceries'),
  r('/\\bFOOD\\s*(TOWN|BAZAAR|MART)\\b/i', 'Groceries'),
  r('instacart', 'Groceries'),
  r('costco', 'Groceries'),
  r('/\\bSAM.?S\\s+CLUB\\b/i', 'Groceries'),

  // ---- Dining ------------------------------------------------------------
  r('starbucks', 'Dining'),
  r('dunkin', 'Dining'),
  r('/\\bBLUE\\s+BOTTLE\\b/i', 'Dining'),
  r('chipotle', 'Dining'),
  r('sweetgreen', 'Dining'),
  r('doordash', 'Dining'),
  r('/\\bDD\\s+DOORDASH\\b/i', 'Dining'),
  r('uber eats', 'Dining'),
  r('ubereats', 'Dining'),
  r('grubhub', 'Dining'),
  r('seamless', 'Dining'),
  r('caviar', 'Dining'),
  r('postmates', 'Dining'),
  r('/\\b(RESTAURANT|PIZZA|SUSHI|TAQUERIA|CAFE|COFFEE|BAKERY|DELI|BAR\\s*&\\s*GRILL|BREWING|BREWERY)\\b/i', 'Dining'),
  r('mcdonald', 'Dining'),
  r('/\\bSHAKE\\s+SHACK\\b/i', 'Dining'),

  // ---- Transportation / Auto --------------------------------------------
  r('/\\bUBER\\b(?!\\s*EATS)/i', 'Transportation'),
  r('lyft', 'Transportation'),
  r('/\\bMTA\\b/i', 'Transportation'),
  r('/\\bOMNY\\b/i', 'Transportation'),
  r('/\\bNJ\\s*TRANSIT\\b/i', 'Transportation'),
  r('amtrak', 'Transportation'),
  r('/\\bE-?ZPASS\\b/i', 'Auto & Gas'),
  r('/\\bPARKING\\b|\\bPARK\\s*(METER|GARAGE|LOT)\\b/i', 'Auto & Gas'),
  r('shell oil', 'Auto & Gas'),
  r('/\\b(EXXONMOBIL|EXXON|MOBIL|CHEVRON|SUNOCO|BP|WAWA\\s*FUEL|SPEEDWAY|CITGO)\\b/i', 'Auto & Gas'),
  r('/\\bTESLA\\s*(SUPERCHARG|SC\\b)/i', 'Auto & Gas'),
  r('/\\b(JIFFY\\s*LUBE|MIDAS|PEP\\s*BOYS|AUTOZONE|VALVOLINE)\\b/i', 'Auto & Gas'),
  r('/\\bDMV\\b/i', 'Auto & Gas'),

  // ---- Insurance ---------------------------------------------------------
  r('geico', 'Insurance'),
  r('progressive', 'Insurance'),
  r('state farm', 'Insurance'),
  r('allstate', 'Insurance'),
  r('/\\bLEMONADE\\s*INS/i', 'Insurance'),
  r('/\\bINSURANCE\\b/i', 'Insurance'),
  r('/\\b(AETNA|CIGNA|UNITEDHEALTH|OSCAR\\s+HEALTH|BLUE\\s+CROSS|ANTHEM)\\b/i', 'Insurance'),

  // ---- Health ------------------------------------------------------------
  r('cvs', 'Health'),
  r('walgreens', 'Health'),
  r('rite aid', 'Health'),
  r('duane reade', 'Health'),
  r('/\\b(PHARMACY|DENTAL|DENTIST|ORTHODON|MEDICAL|CLINIC|HOSPITAL|LABCORP|QUEST\\s+DIAGNOSTIC|OPTOMETR|PHYSICAL\\s+THERAP)\\b/i', 'Health'),
  r('/\\bONE\\s*MEDICAL\\b/i', 'Health'),
  r('zocdoc', 'Health'),

  // ---- Subscriptions -----------------------------------------------------
  r('netflix', 'Subscriptions'),
  r('spotify', 'Subscriptions'),
  r('hulu', 'Subscriptions'),
  r('disney plus', 'Subscriptions'),
  r('disney+', 'Subscriptions'),
  r('/\\bHBO\\b|\\bMAX\\.COM\\b/i', 'Subscriptions'),
  r('youtube premium', 'Subscriptions'),
  r('/\\bAPPLE\\.COM\\/BILL\\b/i', 'Subscriptions'),
  r('/\\bAPPLE\\s+(ONE|MUSIC|TV|ICLOUD|SERVICES)\\b/i', 'Subscriptions'),
  r('/\\bICLOUD\\b/i', 'Subscriptions'),
  r('google storage', 'Subscriptions'),
  r('/\\bGOOGLE\\s*\\*/i', 'Subscriptions'),
  r('dropbox', 'Subscriptions'),
  r('/\\bOPENAI\\b/i', 'Subscriptions'),
  r('anthropic', 'Subscriptions'),
  r('claude.ai', 'Subscriptions'),
  r('github', 'Subscriptions'),
  r('/\\bADOBE\\b/i', 'Subscriptions'),
  r('/\\bMICROSOFT\\b/i', 'Subscriptions'),
  r('notion', 'Subscriptions'),
  r('/\\bLINKEDIN\\b/i', 'Subscriptions'),
  r('/\\b(EQUINOX|PLANET\\s*FITNESS|BLINK\\s*FITNESS|CRUNCH\\s*FITNESS|LIFE\\s*TIME|SOULCYCLE|CLASSPASS|GYM)\\b/i', 'Subscriptions'),
  r('/\\bNYTIMES\\b|NEW\\s+YORK\\s+TIMES/i', 'Subscriptions'),

  // ---- Shopping ----------------------------------------------------------
  r('/\\bAMZN\\b|amazon/i', 'Shopping'),
  r('target', 'Shopping'),
  r('walmart', 'Shopping'),
  r('/\\bBEST\\s*BUY\\b/i', 'Shopping'),
  r('/\\bAPPLE\\s+STORE\\b/i', 'Shopping'),
  r('/\\b(UNIQLO|ZARA|H&M|NORDSTROM|MACY|GAP|OLD\\s+NAVY|LULULEMON|NIKE|ADIDAS)\\b/i', 'Shopping'),
  r('etsy', 'Shopping'),
  r('ebay', 'Shopping'),
  r('/\\bSHEIN\\b|\\bTEMU\\b/i', 'Shopping'),
  r('/\\bB&H\\s+PHOTO\\b/i', 'Shopping'),
  r('/\\bWB\\s+MASON\\b|\\bSTAPLES\\b|OFFICE\\s+DEPOT/i', 'Shopping'),

  // ---- Travel ------------------------------------------------------------
  r('/\\b(DELTA|UNITED|AMERICAN)\\s+AIR/i', 'Travel'),
  r('/\\b(JETBLUE|SOUTHWEST|ALASKA\\s+AIR|SPIRIT\\s+AIR|FRONTIER)\\b/i', 'Travel'),
  r('airbnb', 'Travel'),
  r('/\\bVRBO\\b/i', 'Travel'),
  r('booking.com', 'Travel'),
  r('expedia', 'Travel'),
  r('/\\b(MARRIOTT|HILTON|HYATT|IHG|WESTIN|SHERATON)\\b/i', 'Travel'),
  r('/\\bHOTEL\\b/i', 'Travel'),
  r('/\\b(HERTZ|AVIS|ENTERPRISE\\s+RENT|BUDGET\\s+RENT)\\b/i', 'Travel'),
  r('/\\bTSA\\b|GLOBAL\\s+ENTRY/i', 'Travel'),

  // ---- Entertainment -----------------------------------------------------
  r('/\\b(AMC|REGAL|CINEMARK|ALAMO\\s+DRAFT)\\b/i', 'Entertainment'),
  r('ticketmaster', 'Entertainment'),
  r('stubhub', 'Entertainment'),
  r('eventbrite', 'Entertainment'),
  r('/\\bSTEAM\\s*GAMES\\b|STEAMPOWERED/i', 'Entertainment'),
  r('playstation', 'Entertainment'),
  r('nintendo', 'Entertainment'),
  r('/\\bXBOX\\b/i', 'Entertainment'),
  r('/\\bMUSEUM\\b|\\bTHEATRE\\b|\\bTHEATER\\b/i', 'Entertainment'),

  // ---- Education ---------------------------------------------------------
  r('/\\b(TUITION|UNIVERSITY|COLLEGE|SCHOOL)\\b/i', 'Education'),
  r('coursera', 'Education'),
  r('udemy', 'Education'),
  r('/\\bSALLIE\\s+MAE\\b|NELNET|MOHELA|STUDENT\\s+LOAN/i', 'Education'),

  // ---- Personal care -----------------------------------------------------
  r('/\\b(BARBER|SALON|SPA|NAILS|HAIR)\\b/i', 'Personal Care'),
  r('sephora', 'Personal Care'),
  r('/\\bULTA\\b/i', 'Personal Care'),

  // ---- Gifts & donations -------------------------------------------------
  r('/\\b(DONATION|CHARITY|GOFUNDME|RED\\s+CROSS|UNICEF|WIKIMEDIA)\\b/i', 'Gifts & Donations'),
  r('/\\bPATREON\\b/i', 'Gifts & Donations'),

  // ---- Fees & interest ---------------------------------------------------
  r('/\\bINTEREST\\s+CHARGE(D)?\\b/i', 'Fees & Interest'),
  r('/\\b(OVERDRAFT|NSF)\\b/i', 'Fees & Interest'),
  r('/\\b(MONTHLY|MAINTENANCE|SERVICE)\\s+FEE\\b/i', 'Fees & Interest'),
  r('/\\bLATE\\s+FEE\\b/i', 'Fees & Interest'),
  r('/\\bFOREIGN\\s+TRANSACTION\\s+FEE\\b/i', 'Fees & Interest'),
  r('/\\bWIRE\\s+FEE\\b/i', 'Fees & Interest'),

  // ---- Taxes -------------------------------------------------------------
  r('/\\bIRS\\s+USATAXPYMT\\b/i', 'Taxes'),
  r('/\\bNYS\\s+DTF\\b/i', 'Taxes'),
  r('turbotax', 'Taxes'),
  r('/\\bTAX\\s+PAYMENT\\b/i', 'Taxes'),

  // ---- Cash --------------------------------------------------------------
  r('/\\bATM\\b/i', 'Cash & ATM'),
  r('/\\bCASH\\s+WITHDRAWAL\\b/i', 'Cash & ATM'),
  r('/\\bWITHDRWL\\b/i', 'Cash & ATM'),
]

export const BUILTIN_RULES: Rule[] = RAW.map((x, i) => ({
  ...x,
  id: `builtin-${String(i).padStart(3, '0')}`,
  enabled: true,
  builtin: true,
}))
