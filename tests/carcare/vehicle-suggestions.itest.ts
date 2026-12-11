import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'

vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))

import prisma from '@/db/db'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { activateTemplate, createCustomEvent } from '@/lib/carcare/events'
import { GET as getVehicle } from '@/app/api/carcare/vehicles/[id]/route'

const stamp = Date.now()
let organizationId: string
let userId: string
let vehicleId: string

const suggestedKeys = async () => {
  const response = await getVehicle(
    new Request(`http://localhost/api/carcare/vehicles/${vehicleId}`) as never,
    { params: Promise.resolve({ id: vehicleId }) },
  )
  expect(response.status).toBe(200)
  const body = await response.json()
  return body.suggestions.map((s: { key: string }) => s.key) as string[]
}

const addCustomEvent = (name: string, category: string) =>
  prisma.$transaction((tx) =>
    createCustomEvent(tx, vehicleId, { name, category, recurrenceType: 'ONE_TIME' } as never),
  )

beforeAll(async () => {
  const organization = await prisma.organization.create({
    data: { name: `ITEST suggestions ${stamp}`, country: 'SK' },
  })
  organizationId = organization.id
  const user = await prisma.user.create({
    data: { email: `itest-suggestions-${stamp}@example.test`, organizationId },
  })
  userId = user.id
  const vehicle = await prisma.myVehicle.create({
    data: {
      organizationId,
      userId,
      type: 'ITEST',
      registration: `SG-${stamp % 100000000}`,
      powertrain: 'DIESEL',
      country: null,
    },
  })
  vehicleId = vehicle.id

  vi.mocked(resolveCarCareSession).mockResolvedValue({
    userId,
    organizationId,
    role: 'CLIENT',
    garageRole: 'OWNER',
    canModify: true,
  } as never)
})

afterAll(async () => {
  try {
    await prisma.eventOccurrence.deleteMany({ where: { vehicleId } })
    await prisma.recurringEvent.deleteMany({ where: { vehicleId } })
    await prisma.myVehicle.deleteMany({ where: { id: vehicleId } })
    await prisma.user.deleteMany({ where: { id: userId } })
    await prisma.organization.deleteMany({ where: { id: organizationId } })
  } finally {
    await prisma.$disconnect()
  }
})

describe('suggested events of a vehicle', () => {
  it('offers the legal obligations of the organisation country to a vehicle without a country', async () => {
    expect(await suggestedKeys()).toEqual(
      expect.arrayContaining(['stk', 'ek', 'pzp', 'winter_tyres', 'summer_tyres']),
    )
  })

  it('stops offering a template once it is added', async () => {
    await prisma.$transaction((tx) => activateTemplate(tx, { vehicleId, templateKey: 'pzp' }))
    expect(await suggestedKeys()).not.toContain('pzp')
  })

  it('does not offer what the vehicle already has as a hand-made event of the same name', async () => {
    await addCustomEvent('Prezutie na zimné pneumatiky', 'tyres')
    const keys = await suggestedKeys()
    expect(keys).not.toContain('winter_tyres')
    expect(keys).toContain('summer_tyres')
  })

  it('does not offer STK and EK when a hand-made event carries their codes', async () => {
    await addCustomEvent('STK/EK', 'inspection')
    const keys = await suggestedKeys()
    expect(keys).not.toContain('stk')
    expect(keys).not.toContain('ek')
  })

  it('offers it again after the hand-made event is deleted', async () => {
    await prisma.recurringEvent.updateMany({
      where: { vehicleId, name: 'Prezutie na zimné pneumatiky' },
      data: { deletedAt: new Date() },
    })
    expect(await suggestedKeys()).toContain('winter_tyres')
  })
})
