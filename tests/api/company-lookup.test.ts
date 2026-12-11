import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const searchCompanies = vi.fn()
const findDic = vi.fn()

vi.mock('@/lib/companyLookup', async (original) => ({
  ...(await original<typeof import('@/lib/companyLookup')>()),
  searchCompanies: (...args: unknown[]) => searchCompanies(...args),
  findDic: (...args: unknown[]) => findDic(...args),
}))

import { GET } from '@/app/api/company-lookup/route'

let caller = 0
const get = (query: string) =>
  GET(
    new NextRequest(`http://localhost/api/company-lookup?${query}`, {
      headers: { 'cf-connecting-ip': `203.0.113.${caller}` },
    }),
  )

describe('GET /api/company-lookup', () => {
  beforeEach(() => {
    caller += 1
    searchCompanies.mockReset()
    findDic.mockReset()
  })

  it('returns the companies found for a query', async () => {
    const companies = [
      { name: 'ESET, spol. s r.o.', ico: '31333532', street: '', postalCode: '', city: '' },
    ]
    searchCompanies.mockResolvedValue({ status: 'ok', companies })

    const res = await get('q=eset')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ companies })
  })

  it('answers 503 when the register is unavailable', async () => {
    searchCompanies.mockResolvedValue({ status: 'unavailable' })

    expect((await get('q=eset')).status).toBe(503)
  })

  it('rejects a missing or oversized query', async () => {
    expect((await get('q=')).status).toBe(400)
    expect((await get(`q=${'a'.repeat(101)}`)).status).toBe(400)
    expect(searchCompanies).not.toHaveBeenCalled()
  })

  it('returns the DIČ for an IČO and rejects anything that is not one', async () => {
    findDic.mockResolvedValue('2020317068')

    expect(await (await get('ico=31333532')).json()).toEqual({ dic: '2020317068' })
    expect((await get('ico=abc')).status).toBe(400)
  })

  it('limits how often one address can search', async () => {
    searchCompanies.mockResolvedValue({ status: 'ok', companies: [] })

    const statuses = []
    for (let i = 0; i < 41; i += 1) statuses.push((await get('q=eset')).status)

    expect(statuses.slice(0, 40).every((s) => s === 200)).toBe(true)
    expect(statuses[40]).toBe(429)
  })
})
