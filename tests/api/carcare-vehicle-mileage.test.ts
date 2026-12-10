import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))
vi.mock('@/lib/carcare/garage', () => ({ canModifyVehicle: vi.fn() }))

const tx = {
  myVehicle: { findFirst: vi.fn() },
  myVehicleMileage: { create: vi.fn() },
}
vi.mock('@/db/db', () => ({
  default: { $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)) },
}))

import { sameOriginOk } from '@/lib/sameOrigin'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { canModifyVehicle } from '@/lib/carcare/garage'
import { POST } from '@/app/api/carcare/vehicles/[id]/mileage/route'

const session = vi.mocked(resolveCarCareSession)
const canModify = vi.mocked(canModifyVehicle)

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/carcare/vehicles/v1/mileage', {
      method: 'POST',
      body: JSON.stringify(body),
    }) as any,
    { params: Promise.resolve({ id: 'v1' }) },
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(sameOriginOk).mockReturnValue(true)
  session.mockResolvedValue({
    userId: 'u1',
    organizationId: 'org1',
    role: 'CLIENT',
    garageRole: 'OWNER',
    canModify: true,
  })
  canModify.mockResolvedValue(true)
  tx.myVehicle.findFirst.mockResolvedValue({ id: 'v1', organizationId: 'vehicle-org' })
})

describe('POST /api/carcare/vehicles/[id]/mileage', () => {
  it('records the reading under the vehicle’s organization and the caller', async () => {
    const res = await post({ kilometers: 121600.4 })

    expect(res.status).toBe(200)
    expect(tx.myVehicleMileage.create).toHaveBeenCalledWith({
      data: {
        vehicleId: 'v1',
        organizationId: 'vehicle-org',
        userId: 'u1',
        kilometers: 121600,
        date: expect.any(Date),
      },
    })
  })

  it.each([[-1], [10_000_000], ['121600'], [null], [undefined], [Number.NaN]])(
    'rejects %s as a reading',
    async (kilometers) => {
      const res = await post({ kilometers })

      expect(res.status).toBe(400)
      expect(tx.myVehicleMileage.create).not.toHaveBeenCalled()
    },
  )

  it('rejects a cross-site request', async () => {
    vi.mocked(sameOriginOk).mockReturnValue(false)

    expect((await post({ kilometers: 1 })).status).toBe(403)
    expect(tx.myVehicleMileage.create).not.toHaveBeenCalled()
  })

  it('rejects an unauthenticated caller', async () => {
    session.mockResolvedValue(null)

    expect((await post({ kilometers: 1 })).status).toBe(401)
    expect(tx.myVehicleMileage.create).not.toHaveBeenCalled()
  })

  it('rejects a caller who may not modify the vehicle', async () => {
    canModify.mockResolvedValue(false)

    expect((await post({ kilometers: 1 })).status).toBe(403)
    expect(canModify).toHaveBeenCalledWith(tx, 'u1', 'v1')
    expect(tx.myVehicleMileage.create).not.toHaveBeenCalled()
  })

  it('returns 404 for a deleted or unknown vehicle', async () => {
    tx.myVehicle.findFirst.mockResolvedValue(null)

    expect((await post({ kilometers: 1 })).status).toBe(404)
    expect(tx.myVehicle.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'v1', deletedAt: null } }),
    )
  })
})
