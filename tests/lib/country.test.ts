import { describe, expect, it } from 'vitest'
import { COUNTRY_CODES, normalizeCountryCode } from '@/lib/country'

describe('normalizeCountryCode', () => {
  it('returns the upper-case code for a country on the list', () => {
    expect(normalizeCountryCode('SK')).toBe('SK')
    expect(normalizeCountryCode(' cz ')).toBe('CZ')
  })

  it('rejects typed-out names, unknown codes and non-strings', () => {
    expect(normalizeCountryCode('Slovensko')).toBeNull()
    expect(normalizeCountryCode('XX')).toBeNull()
    expect(normalizeCountryCode('')).toBeNull()
    expect(normalizeCountryCode(undefined)).toBeNull()
    expect(normalizeCountryCode(421)).toBeNull()
  })

  it('offers Slovakia and its neighbours', () => {
    expect(COUNTRY_CODES).toEqual(expect.arrayContaining(['SK', 'CZ', 'HU', 'AT', 'PL']))
  })
})
