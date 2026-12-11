import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  findDic,
  normalizeIco,
  rankCompanies,
  resetCompanyLookupState,
  searchCompanies,
  toCompanyMatch,
} from '@/lib/companyLookup'

const eset = {
  identifiers: [{ value: '31333532', validFrom: '1992-09-17' }],
  fullNames: [
    { value: 'ESET, s.r.o.', validFrom: '1992-09-17', validTo: '1996-01-01' },
    { value: 'ESET, spol. s r.o.', validFrom: '1996-01-02' },
  ],
  addresses: [
    {
      validFrom: '2010-01-01',
      street: 'Einsteinova',
      regNumber: 0,
      buildingNumber: '24',
      postalCodes: ['85101'],
      municipality: { value: 'Bratislava' },
    },
    {
      validFrom: '1992-09-17',
      validTo: '2009-12-31',
      street: 'Pionierska',
      regNumber: 0,
      buildingNumber: '9/A',
      postalCodes: ['83102'],
      municipality: { value: 'Bratislava' },
    },
  ],
}

const soleTrader = {
  identifiers: [{ value: '40277356', validFrom: '2006-01-01' }],
  fullNames: [{ value: 'Peter Novák - LTM', validFrom: '2006-01-01' }],
  addresses: [
    {
      validFrom: '2006-01-01',
      street: 'Jánošíkova',
      regNumber: 255,
      buildingNumber: '1',
      postalCodes: ['01001'],
      municipality: { value: 'Žilina' },
    },
  ],
}

const match = (name: string, ico: string) => ({ name, ico, street: '', postalCode: '', city: '' })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('company lookup', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    resetCompanyLookupState()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('accepts only an eight-digit IČO', () => {
    expect(normalizeIco('31 333 532')).toBe('31333532')
    expect(normalizeIco('3133353')).toBeNull()
    expect(normalizeIco('SK31333532')).toBeNull()
  })

  it('takes the current name and address, not the historical ones', () => {
    expect(toCompanyMatch(eset)).toEqual({
      name: 'ESET, spol. s r.o.',
      ico: '31333532',
      street: 'Einsteinova 24',
      postalCode: '851 01',
      city: 'Bratislava',
    })
  })

  it('joins the register number and the building number', () => {
    expect(toCompanyMatch(soleTrader)?.street).toBe('Jánošíkova 255/1')
  })

  it('leaves the address empty when the registered seat is abroad', () => {
    const abroad = {
      ...soleTrader,
      addresses: [{ ...soleTrader.addresses[0], country: { code: '203' } }],
    }
    const atHome = {
      ...soleTrader,
      addresses: [{ ...soleTrader.addresses[0], country: { code: '703' } }],
    }

    expect(toCompanyMatch(abroad)).toMatchObject({ street: '', postalCode: '', city: '' })
    expect(toCompanyMatch(atHome)?.city).toBe('Žilina')
  })

  it('skips an entity without a current name or IČO', () => {
    expect(toCompanyMatch({ identifiers: [], fullNames: [] })).toBeNull()
  })

  it('ranks an exact name first, then names that start with the query', () => {
    const ranked = rankCompanies('eset', [
      match('RESET, spol. s r.o.', '36446718'),
      match('ESET Research, s.r.o.', '11111111'),
      match('Atlas Eset Slovakia s.r.o.', '22222222'),
      match('ESET', '33333333'),
    ])

    expect(ranked.map((c) => c.name)).toEqual([
      'ESET',
      'ESET Research, s.r.o.',
      'Atlas Eset Slovakia s.r.o.',
      'RESET, spol. s r.o.',
    ])
  })

  it('ignores diacritics and returns at most eight suggestions', () => {
    const many = Array.from({ length: 12 }, (_, i) => match(`Železiarstvo ${i}`, `0000000${i}`))

    const ranked = rankCompanies('zelez', many)

    expect(ranked).toHaveLength(8)
  })

  it('searches by IČO when the query is eight digits', async () => {
    fetchMock.mockResolvedValue(json({ results: [eset] }))

    const result = await searchCompanies('31333532')

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://api.statistics.sk/rpo/v1/search?identifier=31333532',
    )
    expect(result).toEqual({ status: 'ok', companies: [toCompanyMatch(eset)] })
  })

  it('searches active companies by name', async () => {
    fetchMock.mockResolvedValue(json({ results: [soleTrader, eset] }))

    const result = await searchCompanies('eset')

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('fullName')).toBe('eset')
    expect(url.searchParams.get('onlyActive')).toBe('true')
    expect(result.status === 'ok' && result.companies[0].ico).toBe('31333532')
  })

  it('does not call the register for a name shorter than three characters', async () => {
    const result = await searchCompanies('es')

    expect(result).toEqual({ status: 'ok', companies: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers a repeated query from the cache', async () => {
    fetchMock.mockResolvedValue(json({ results: [eset] }))

    await searchCompanies('ESET')
    await searchCompanies(' eset ')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops calling the register for a while after it refuses a request', async () => {
    fetchMock.mockResolvedValue(new Response('busy', { status: 503 }))

    expect(await searchCompanies('eset')).toEqual({ status: 'unavailable' })
    expect(await searchCompanies('slovnaft')).toEqual({ status: 'unavailable' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('waits and retries once when the register asks to slow down', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '1' } }))
      .mockResolvedValueOnce(json({ results: [eset] }))

    const pending = searchCompanies('eset')
    await vi.advanceTimersByTimeAsync(1000)
    const result = await pending
    vi.useRealTimers()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.status).toBe('ok')
  })

  it('keeps trying later searches after the register slowed one down twice', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(json({ results: [eset] }))

    const first = searchCompanies('eset')
    await vi.advanceTimersByTimeAsync(1000)
    const second = searchCompanies('eset spol')
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()

    expect(await first).toEqual({ status: 'unavailable' })
    expect((await second).status).toBe('ok')
  })

  it('reports the register as unavailable when the request fails', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'))

    expect(await searchCompanies('eset')).toEqual({ status: 'unavailable' })
  })

  it('reads the DIČ from the accounting unit with the same IČO', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ id: [7, 8] }))
      .mockResolvedValueOnce(json({ stav: 'ZMAZANÉ' }))
      .mockResolvedValueOnce(json({ ico: '31333532', dic: '2020317068' }))

    expect(await findDic('31333532')).toBe('2020317068')
  })

  it('returns no DIČ when the register has no matching unit', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: [] }))

    expect(await findDic('31333532')).toBeNull()
  })
})
