import { describe, expect, it } from 'vitest'
import { derivePattern, patternMatches, significantTokens } from '../src/categorize/pattern'

describe('significantTokens', () => {
  it('keeps the business and drops the branch', () => {
    expect(significantTokens('CHECKCARD 1203 ELEVEN FORT MYERS FL')).toEqual([
      'ELEVEN', 'FORT', 'MYERS',
    ])
    expect(significantTokens('SQ *LUCALI BROOKLYN NY')).toEqual(['LUCALI', 'BROOKLYN'])
    expect(significantTokens('AMAZON MKTP US*2H4KL9')).toEqual(['AMAZON', 'MKTP'])
  })
})

describe('derivePattern', () => {
  const waiting = ['ELEVEN FORT MYERS', 'ELEVEN ORLANDO', 'ELEVEN TAMPA', 'LUCALI BROOKLYN']

  it('finds the part two branches of one chain share', () => {
    const p = derivePattern('ELEVEN FORT MYERS', waiting)
    expect(p.phrase).toBe('ELEVEN')
    expect(p.alsoMatches).toEqual(['ELEVEN ORLANDO', 'ELEVEN TAMPA'])
    expect(patternMatches(p.pattern, 'ELEVEN ORLANDO')).toBe(true)
    expect(patternMatches(p.pattern, 'LUCALI BROOKLYN')).toBe(false)
  })

  it('matches the raw descriptor the bank printed, not just the clean name', () => {
    const p = derivePattern('ELEVEN FORT MYERS', waiting)
    expect(patternMatches(p.pattern, 'CHECKCARD 1211 ELEVEN ORLANDO 3312 ORLANDO FL')).toBe(true)
  })

  it('stays specific when nothing else would be caught', () => {
    const p = derivePattern('LUCALI BROOKLYN', waiting)
    expect(p.alsoMatches).toEqual([])
    expect(patternMatches(p.pattern, 'SQ *LUCALI BROOKLYN NY')).toBe(true)
    expect(patternMatches(p.pattern, 'ELEVEN ORLANDO')).toBe(false)
  })

  it('can share a run that is not at the start of the name', () => {
    const p = derivePattern('FORT MYERS AUTO REPAIR', [
      'FORT MYERS AUTO REPAIR',
      'ORLANDO AUTO REPAIR',
    ])
    expect(p.phrase).toBe('AUTO REPAIR')
    expect(p.alsoMatches).toEqual(['ORLANDO AUTO REPAIR'])
  })

  it('never proposes a bare two-letter fragment', () => {
    const p = derivePattern('EL AL ISRAEL AIRLINES', ['EL AL ISRAEL AIRLINES'])
    expect(p.phrase.replace(/\s/g, '').length).toBeGreaterThanOrEqual(4)
  })
})
