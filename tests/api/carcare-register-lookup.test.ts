import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))
vi.mock('@/lib/carcare/garage', () => ({ canModifyVehicle: vi.fn() }))
vi.mock('@/lib/carcare/vehicleRegister', async (original) => ({
  ...(await original<typeof import('@/lib/carcare/vehicleRegister')>()),
  lookupPlate: vi.fn(),
}))

const tx = { myVehicle: { findFirst: vi.fn() } }
const update = vi.fn()
vi.mock('@/db/db', () => ({
  default: {
    $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
    myVehicle: { update: (...args: unknown[]) => update(...args) },
  },
}))

import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { canModifyVehicle } from '@/lib/carcare/garage'
import { lookupPlate } from '@/lib/carcare/vehicleRegister'
import { POST } from '@/app/api/carcare/vehicles/[id]/register-lookup/route'

const lookup = vi.mocked(lookupPlate)
let vehicleSeq = 0
let vehicleId = 'v0'

const bmw = {
  vin: 'WBAUG31050PU29216',
  make: 'BMW',
  model: '118 d',
  year: 2005,
  powertrain: 'DIESEL' as const,
  color: 'Strieborná',
  powerKw: 89,
}
const octavia = { ...bmw, vin: 'TMBJJ7NE8J0123456', make: 'Škoda', model: 'Octavia' }

const post = (body: unknown = {}) =>
  POST(
    new Request(`http://localhost/api/carcare/vehicles/${vehicleId}/register-lookup`, {
      method: 'POST',
      body: JSON.stringify(body),
    }) as any,
    { params: Promise.resolve({ id: vehicleId }) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  vehicleSeq += 1
  vehicleId = `v${vehicleSeq}`
  vi.mocked(resolveCarCareSession).mockResolvedValue({
    userId: `user-${vehicleSeq}`,
    organizationId: 'org1',
    role: 'CLIENT',
    garageRole: 'OWNER',
    canModify: true,
  })
  vi.mocked(canModifyVehicle).mockResolvedValue(true)
  tx.myVehicle.findFirst.mockResolvedValue({
    id: vehicleId,
    registration: 'BL001AA',
    country: null,
    make: 'Bavorák',
    model: null,
    vin: null,
    organizationRelation: { country: null },
  })
})

describe('POST /api/carcare/vehicles/[id]/register-lookup', () => {
  it('fills only the empty fields and records the check', async () => {
    lookup.mockResolvedValue({ status: 'ok', vehicles: [bmw] })

    const res = await post()

    expect(lookup).toHaveBeenCalledWith('SK', 'BL001AA')
    expect((await res.json()).status).toBe('filled')
    const data = update.mock.calls[0][0].data
    expect(data).toMatchObject({ model: '118 d', vin: 'WBAUG31050PU29216', powerKw: 89 })
    expect(data).not.toHaveProperty('make')
    expect(data.registerCheckedAt).toBeInstanceOf(Date)
  })

  it('asks the user to pick when the plate matches several vehicles, then fills the pick', async () => {
    lookup.mockResolvedValue({ status: 'ok', vehicles: [bmw, octavia] })

    const first = await post()
    expect(await first.json()).toMatchObject({ status: 'choose' })
    expect(update).not.toHaveBeenCalled()

    const second = await post({ vin: 'tmbjj7ne8j0123456' })
    expect((await second.json()).status).toBe('filled')
    expect(update.mock.calls[0][0].data.model).toBe('Octavia')
  })

  it('records the check when the register does not know the plate', async () => {
    lookup.mockResolvedValue({ status: 'not_found' })

    expect(await (await post()).json()).toEqual({ status: 'not_found' })
    expect(Object.keys(update.mock.calls[0][0].data)).toEqual(['registerCheckedAt'])
  })

  it('changes nothing when the register is unavailable', async () => {
    lookup.mockResolvedValue({ status: 'unavailable' })

    expect(await (await post()).json()).toEqual({ status: 'unavailable' })
    expect(update).not.toHaveBeenCalled()
  })

  it('does not look up a vehicle registered outside Slovakia', async () => {
    tx.myVehicle.findFirst.mockResolvedValue({
      id: vehicleId,
      registration: '1AB2345',
      country: 'CZ',
      organizationRelation: { country: 'SK' },
    })

    expect(await (await post()).json()).toEqual({ status: 'unsupported_country' })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('refuses someone who cannot modify the vehicle', async () => {
    vi.mocked(canModifyVehicle).mockResolvedValue(false)

    expect((await post()).status).toBe(403)
    expect(lookup).not.toHaveBeenCalled()
  })
})
