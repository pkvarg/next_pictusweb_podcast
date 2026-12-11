import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  emptyFieldUpdates,
  lookupPlate,
  normalizePlate,
  powertrainFromFuel,
  resetVehicleRegisterCache,
  resolveLookupCountry,
  toRegisterVehicle,
} from '@/lib/carcare/vehicleRegister'
import { sanitizeVehicleExtras } from '@/lib/carcare/vehicleFields'

const basic = {
  vin: 'WBAUG31050PU29216',
  brand: 'BMW',
  model: '118 d',
  year_of_production: 2010,
  vehicle_category: null,
  vehicle_type: 'osobné vozidlo, max. 8 miest na sedenie okrem miesta pre vodiča',
  body_type: 'AB hatchback 5dv.',
  fuel: 'diesel',
  color: 'Strieborná metalíza svetlá',
  volume_ccm: 1995,
  power_kw: 89,
  weight_max: 1810,
  seats: 5,
  doors: null,
  gearbox: 'MT',
  first_registration_year: 2005,
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

describe('vehicle register lookup', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    resetVehicleRegisterCache()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('OVERENIE_DIGITAL_API_KEY', 'test-key')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('normalises a plate and rejects anything that is not one', () => {
    expect(normalizePlate(' ba-123 cd ')).toBe('BA123CD')
    expect(normalizePlate('B')).toBeNull()
    expect(normalizePlate('BA/123')).toBeNull()
    expect(normalizePlate(null)).toBeNull()
  })

  it('takes the country from the vehicle, then the organisation, then Slovakia', () => {
    expect(resolveLookupCountry('CZ', 'SK')).toBe('CZ')
    expect(resolveLookupCountry(null, 'cz')).toBe('CZ')
    expect(resolveLookupCountry('', 'Slovensko')).toBe('SK')
    expect(resolveLookupCountry(null, null)).toBe('SK')
  })

  it('maps the register fuel to a powertrain and leaves unknown fuel empty', () => {
    expect(powertrainFromFuel('diesel')).toBe('DIESEL')
    expect(powertrainFromFuel('petrol')).toBe('PETROL')
    expect(powertrainFromFuel('plug-in hybrid')).toBe('PHEV')
    expect(powertrainFromFuel('electric')).toBe('BEV')
    expect(powertrainFromFuel('something else')).toBeNull()
    expect(powertrainFromFuel(null)).toBeNull()
  })

  it('maps the register answer to vehicle fields', () => {
    expect(toRegisterVehicle(basic)).toEqual({
      vin: 'WBAUG31050PU29216',
      make: 'BMW',
      model: '118 d',
      year: 2005,
      powertrain: 'DIESEL',
      firstRegistrationYear: 2005,
      color: 'Strieborná metalíza svetlá',
      bodyType: 'AB hatchback 5dv.',
      vehicleKind: 'osobné vozidlo, max. 8 miest na sedenie okrem miesta pre vodiča',
      category: null,
      gearbox: 'MT',
      engineCcm: 1995,
      powerKw: 89,
      seats: 5,
      doors: null,
      maxWeightKg: 1810,
    })
  })

  it('fills only the fields the vehicle has empty', () => {
    const updates = emptyFieldUpdates(
      { make: 'Bavorák', model: '', vin: null, year: 2006, color: null },
      toRegisterVehicle(basic),
    )

    expect(updates).toMatchObject({ model: '118 d', vin: 'WBAUG31050PU29216', powerKw: 89 })
    expect(updates).not.toHaveProperty('make')
    expect(updates).not.toHaveProperty('year')
    expect(updates).not.toHaveProperty('doors')
  })

  it('drops out-of-range numbers and trims text typed by the user', () => {
    expect(
      sanitizeVehicleExtras({ seats: 0, powerKw: 89.4, tyreSize: ' 205/55 R16 ', color: '  ' }),
    ).toEqual({ seats: null, powerKw: 89, tyreSize: '205/55 R16', color: null })
  })

  it('asks the register with the key and returns the vehicles', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ basic }] }))

    const result = await lookupPlate('SK', 'bl 001 aa')

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://overenie.digital/api/v1/vehicles/license-plates/SK/BL001AA',
    )
    expect(fetchMock.mock.calls[0][1].headers['X-API-Key']).toBe('test-key')
    expect(result.status === 'ok' && result.vehicles[0].make).toBe('BMW')
  })

  it('returns the same vehicle once when the register lists it twice', async () => {
    fetchMock.mockResolvedValue(json({ data: [{ basic }, { basic }] }))

    const result = await lookupPlate('SK', 'BL001AA')

    expect(result.status === 'ok' && result.vehicles).toHaveLength(1)
  })

  it('answers a repeated lookup from the cache, including a plate that was not found', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ basic }] }))
    fetchMock.mockResolvedValueOnce(json({ code: 'vehicle_not_found' }, 404))

    await lookupPlate('SK', 'BL001AA')
    await lookupPlate('SK', 'BL001AA')
    expect(await lookupPlate('SK', 'ZZ999ZZ')).toEqual({ status: 'not_found' })
    expect(await lookupPlate('SK', 'ZZ999ZZ')).toEqual({ status: 'not_found' })

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('tells an exhausted monthly quota apart from the per-minute limit', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 429, { 'x-quota-remaining': '0' }))
    fetchMock.mockResolvedValueOnce(json({}, 429, { 'x-quota-remaining': '12' }))

    expect(await lookupPlate('SK', 'AA111AA')).toEqual({ status: 'quota' })
    expect(await lookupPlate('SK', 'AA111AA')).toEqual({ status: 'unavailable' })
  })

  it('reports a rejected or missing key as not configured', async () => {
    fetchMock.mockResolvedValue(json({}, 401))
    expect(await lookupPlate('SK', 'AA111AA')).toEqual({ status: 'not_configured' })

    vi.stubEnv('OVERENIE_DIGITAL_API_KEY', '')
    expect(await lookupPlate('SK', 'BB222BB')).toEqual({ status: 'not_configured' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not call the register for another country or when the request fails', async () => {
    expect(await lookupPlate('CZ', '1AB2345')).toEqual({ status: 'not_found' })
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockRejectedValue(new Error('timeout'))
    expect(await lookupPlate('SK', 'AA111AA')).toEqual({ status: 'unavailable' })
  })
})
