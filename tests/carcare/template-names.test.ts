import { describe, it, expect } from 'vitest'
import { eventCoversTemplate } from '@/lib/carcare/templateNames'

describe('eventCoversTemplate', () => {
  it('matches the template name in any language', () => {
    expect(eventCoversTemplate('Prezutie na zimné pneumatiky', 'winter_tyres')).toBe(true)
    expect(eventCoversTemplate('Switch to winter tyres', 'winter_tyres')).toBe(true)
    expect(eventCoversTemplate('Wechsel auf Winterreifen', 'winter_tyres')).toBe(true)
    expect(eventCoversTemplate('Téli gumira váltás', 'winter_tyres')).toBe(true)
  })

  it('ignores case and surrounding spaces', () => {
    expect(eventCoversTemplate('  prezutie na ZIMNÉ pneumatiky ', 'winter_tyres')).toBe(true)
  })

  it('matches a hand-typed name that carries the short code', () => {
    expect(eventCoversTemplate('STK/EK', 'stk')).toBe(true)
    expect(eventCoversTemplate('STK/EK', 'ek')).toBe(true)
    expect(eventCoversTemplate('PZP Allianz', 'pzp')).toBe(true)
  })

  it('does not match a different event', () => {
    expect(eventCoversTemplate('Prezutie na zimné pneumatiky', 'summer_tyres')).toBe(false)
    expect(eventCoversTemplate('Zimne pneu', 'winter_tyres')).toBe(false)
    expect(eventCoversTemplate('Výmena oleja', 'regular_service')).toBe(false)
    expect(eventCoversTemplate('STK/EK', 'pzp')).toBe(false)
  })

  it('does not treat a code inside a longer word as a match', () => {
    expect(eventCoversTemplate('Ekologický poplatok', 'ek')).toBe(false)
  })
})
