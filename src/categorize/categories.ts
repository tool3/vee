/**
 * The standard bucket set. Order is display order (roughly fixed costs first,
 * discretionary after, non-spend last).
 */
export const CATEGORIES = [
  'Housing',
  'Utilities',
  'Groceries',
  'Dining',
  'Transportation',
  'Auto & Gas',
  'Insurance',
  'Health',
  'Subscriptions',
  'Shopping',
  'Travel',
  'Entertainment',
  'Education',
  'Personal Care',
  'Gifts & Donations',
  'Fees & Interest',
  'Taxes',
  'Cash & ATM',
  'Uncategorized',
] as const

export type Category = (typeof CATEGORIES)[number]

/** Buckets that describe money moving, not money spent. */
export const NON_SPEND_CATEGORIES = ['Transfers', 'Card Payments', 'Income'] as const

export const ALL_CATEGORIES: string[] = [...CATEGORIES, ...NON_SPEND_CATEGORIES]

export const FALLBACK: Category = 'Uncategorized'

/**
 * Apple Card ships its own category on every row. Trust it as a starting point
 * where our rules find nothing - it is usually right and costs nothing.
 */
export const ISSUER_CATEGORY_MAP: Record<string, string> = {
  // Apple Card
  grocery: 'Groceries',
  restaurants: 'Dining',
  'restaurants & bars': 'Dining',
  transit: 'Transportation',
  auto: 'Auto & Gas',
  'gas & fuel': 'Auto & Gas',
  shopping: 'Shopping',
  merchandise: 'Shopping',
  health: 'Health',
  'health & wellness': 'Health',
  home: 'Housing',
  'home & garden': 'Housing',
  'bills & utilities': 'Utilities',
  services: 'Subscriptions',
  'software & services': 'Subscriptions',
  'fees & adjustments': 'Fees & Interest',
  interest: 'Fees & Interest',

  // Chase, Amex, Citi, Discover and Capital One each ship a category column in
  // their own vocabulary. Reading it costs nothing and is usually right.
  groceries: 'Groceries',
  supermarkets: 'Groceries',
  'food & drink': 'Dining',
  'bars & nightlife': 'Dining',
  'coffee shops': 'Dining',
  'fast food': 'Dining',
  restaurant: 'Dining',
  gas: 'Auto & Gas',
  gasoline: 'Auto & Gas',
  automotive: 'Auto & Gas',
  parking: 'Auto & Gas',
  tolls: 'Auto & Gas',
  transportation: 'Transportation',
  'public transportation': 'Transportation',
  'taxi & rideshare': 'Transportation',
  'car rental': 'Travel',
  airfare: 'Travel',
  airlines: 'Travel',
  lodging: 'Travel',
  hotels: 'Travel',
  travel: 'Travel',
  entertainment: 'Entertainment',
  'movies & entertainment': 'Entertainment',
  'department stores': 'Shopping',
  'merchandise & supplies': 'Shopping',
  'online shopping': 'Shopping',
  'general merchandise': 'Shopping',
  'home improvement': 'Housing',
  rent: 'Housing',
  mortgage: 'Housing',
  utilities: 'Utilities',
  'home & utilities': 'Utilities',
  'phone/cable': 'Utilities',
  internet: 'Utilities',
  medical: 'Health',
  'medical services': 'Health',
  pharmacy: 'Health',
  'health care': 'Health',
  insurance: 'Insurance',
  'professional services': 'Subscriptions',
  'business services': 'Subscriptions',
  subscriptions: 'Subscriptions',
  education: 'Education',
  personal: 'Personal Care',
  'personal care': 'Personal Care',
  'health & beauty': 'Personal Care',
  'charitable donations': 'Gifts & Donations',
  charity: 'Gifts & Donations',
  gifts: 'Gifts & Donations',
  'gifts & donations': 'Gifts & Donations',
  taxes: 'Taxes',
  'government services': 'Taxes',
  'cash advance': 'Cash & ATM',
  atm: 'Cash & ATM',
  fees: 'Fees & Interest',
  'interest charged': 'Fees & Interest',
}


/**
 * Essentials are the things you would still be paying for in a month where you
 * did nothing at all. Splitting spending this way is the one cut that means
 * something to a person without a budget: it separates the part of the month
 * that was decided for you from the part you chose.
 */
export const ESSENTIALS: readonly string[] = [
  'Housing',
  'Utilities',
  'Groceries',
  'Insurance',
  'Health',
  'Transportation',
  'Auto & Gas',
  'Taxes',
  'Education',
  'Fees & Interest',
]

export const isEssential = (category: string): boolean => ESSENTIALS.includes(category)

/** Display order for the category ramp, so a category keeps its colour. */
export const CATEGORY_COLOR_ORDER: readonly string[] = [
  'Housing',
  'Groceries',
  'Dining',
  'Transportation',
  'Auto & Gas',
  'Shopping',
  'Subscriptions',
  'Utilities',
  'Health',
  'Insurance',
  'Travel',
  'Entertainment',
  'Personal Care',
  'Education',
  'Gifts & Donations',
  'Taxes',
  'Cash & ATM',
  'Fees & Interest',
  'Uncategorized',
]
