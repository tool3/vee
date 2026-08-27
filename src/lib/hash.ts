/** FNV-1a. Deterministic, synchronous, good enough for de-duplicating rows. */
export function hash(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

export const txnId = (parts: (string | number)[]): string => hash(parts.join('|'))
