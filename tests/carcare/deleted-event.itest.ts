import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'

vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))

import prisma from '@/db/db'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { createCustomEvent } from '@/lib/carcare/events'
import { DELETE as deleteEvent, GET as getEvent } from '@/app/api/carcare/events/[id]/route'
import { GET as listOccurrences } from '@/app/api/carcare/occurrences/route'
import { GET as getDashboard } from '@/app/api/carcare/dashboard/route'
import { GET as getVehicle } from '@/app/api/carcare/vehicles/[id]/route'
import { GET as getInbox } from '@/app/api/carcare/notifications/inbox/route'

let organizationId: string
let userId: string
let vehicleId: string
let keptEventId: string
let deletedEventId: string

const request = (path: string, method = 'GET') =>
  new Request(`http://localhost${path}`, { method }) as never
const params = (id: string) => ({ params: Promise.resolve({ id }) })

const eventIdsOf = (occurrences: { recurringEvent: { id: string } }[]) =>
  occurrences.map((o) => o.recurringEvent.id)

beforeAll(async () => {
  const user = await prisma.user.findFirst({ where: { organizationId: { not: null } } })
  if (!user?.organizationId) throw new Error('no user with an organization in the test DB')
  organizationId = user.organizationId
  userId = user.id
  const vehicle = await prisma.myVehicle.create({
    data: {
      organizationId,
      userId,
      type: 'ITEST',
      registration: `IT-${Date.now() % 100000000}`,
      powertrain: 'DIESEL',
      country: 'SK',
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

  const dueDate = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const create = (name: string) =>
    prisma.$transaction((tx) =>
      createCustomEvent(tx, vehicleId, {
        name,
        category: 'OTHER',
        recurrenceType: 'ONE_TIME',
        dueDate,
      } as never),
    )
  const kept = await create('Kept event')
  const deleted = await create('Deleted event')
  keptEventId = kept.event.id
  deletedEventId = deleted.event.id

  for (const created of [kept, deleted]) {
    await prisma.notificationDelivery.create({
      data: {
        occurrenceId: created.occurrence.id,
        recurringEventId: created.event.id,
        recipientUserId: userId,
        channel: 'IN_APP',
        stage: 'DEADLINE',
        status: 'SENT',
        scheduledFor: dueDate,
        sentAt: new Date(),
        dedupeKey: `itest-${created.occurrence.id}`,
      } as never,
    })
  }

  const response = await deleteEvent(
    request(`/api/carcare/events/${deletedEventId}`, 'DELETE'),
    params(deletedEventId),
  )
  expect(response.status).toBe(200)
})

afterAll(async () => {
  try {
    await prisma.notificationDelivery.deleteMany({
      where: { recurringEventId: { in: [keptEventId, deletedEventId] } },
    })
    await prisma.eventOccurrence.deleteMany({ where: { vehicleId } })
    await prisma.recurringEvent.deleteMany({ where: { vehicleId } })
    await prisma.myVehicle.deleteMany({ where: { id: vehicleId } })
  } finally {
    await prisma.$disconnect()
  }
})

describe('a deleted event', () => {
  it('answers 404 on its own page', async () => {
    const response = await getEvent(
      request(`/api/carcare/events/${deletedEventId}`),
      params(deletedEventId),
    )
    expect(response.status).toBe(404)
  })

  it('is not in the events list', async () => {
    const response = await listOccurrences(request('/api/carcare/occurrences'))
    const ids = eventIdsOf((await response.json()).occurrences)
    expect(ids).toContain(keptEventId)
    expect(ids).not.toContain(deletedEventId)
  })

  it('is not in the events list with completed ones included', async () => {
    const response = await listOccurrences(
      request('/api/carcare/occurrences?includeCompleted=true'),
    )
    const ids = eventIdsOf((await response.json()).occurrences)
    expect(ids).toContain(keptEventId)
    expect(ids).not.toContain(deletedEventId)
  })

  it('is not on the dashboard', async () => {
    const body = JSON.stringify(await (await getDashboard()).json())
    expect(body).toContain(keptEventId)
    expect(body).not.toContain(deletedEventId)
  })

  it('is not among the open events of its vehicle', async () => {
    const response = await getVehicle(
      request(`/api/carcare/vehicles/${vehicleId}`),
      params(vehicleId),
    )
    const body = JSON.stringify(await response.json())
    expect(body).toContain(keptEventId)
    expect(body).not.toContain(deletedEventId)
  })

  it('has no notifications left in the bell', async () => {
    const inbox = await (await getInbox()).json()
    const ids = inbox.items.map((i: { eventId: string }) => i.eventId)
    expect(ids).toContain(keptEventId)
    expect(ids).not.toContain(deletedEventId)
  })
})
