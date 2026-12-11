import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'

vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))

import prisma from '@/db/db'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { createCustomEvent } from '@/lib/carcare/events'
import { planDeliveries } from '@/lib/carcare/scheduler'
import { bookAppointment } from '@/lib/carcare/appointments'
import { PUT as putNotifications } from '@/app/api/carcare/events/[id]/notifications/route'
import { GET as getEvent, PATCH as patchEvent } from '@/app/api/carcare/events/[id]/route'

const DAY = 24 * 60 * 60 * 1000
const stamp = Date.now()
let organizationId: string
let userId: string
let vehicleId: string

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const send = (path: string, method: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as never

const saveRules = async (eventId: string, body: unknown) => {
  const response = await putNotifications(
    send(`/api/carcare/events/${eventId}/notifications`, 'PUT', body),
    params(eventId),
  )
  expect(response.status).toBe(200)
}

const rule = (stage: string, active: boolean, leadDays = 0) => ({
  stage,
  active,
  leadDays,
  channels: ['IN_APP'],
})

async function plannedEvent(dueInDays = 60) {
  const created = await prisma.$transaction((tx) =>
    createCustomEvent(tx, vehicleId, {
      name: `Switch-off ${Math.random()}`,
      category: 'OTHER',
      recurrenceType: 'ONE_TIME',
      dueDate: new Date(Date.now() + dueInDays * DAY),
    } as never),
  )
  await prisma.$transaction((tx) => planDeliveries(tx, created.occurrence.id))
  return { eventId: created.event.id, occurrenceId: created.occurrence.id }
}

const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY)

const scheduled = (occurrenceId: string) =>
  prisma.notificationDelivery.findMany({
    where: { occurrenceId, status: 'SCHEDULED' },
    orderBy: { stage: 'asc' },
  })
const scheduledStages = async (occurrenceId: string) =>
  (await scheduled(occurrenceId)).map((d) => d.stage)

beforeAll(async () => {
  const organization = await prisma.organization.create({
    data: { name: `ITEST switch-off ${stamp}` },
  })
  organizationId = organization.id
  const user = await prisma.user.create({
    data: { email: `itest-switch-off-${stamp}@example.test`, organizationId },
  })
  userId = user.id
  const vehicle = await prisma.myVehicle.create({
    data: { organizationId, userId, type: 'ITEST', registration: `SO-${stamp % 100000000}` },
  })
  vehicleId = vehicle.id

  vi.mocked(resolveCarCareSession).mockResolvedValue({
    userId,
    organizationId,
    role: 'CLIENT',
    garageRole: 'OWNER',
    canModify: true,
  } as never)

  for (const [stage, leadDays] of [
    ['BOOKING', 14],
    ['APPOINTMENT', 1],
    ['DEADLINE', 3],
  ] as const) {
    await prisma.notificationRule.create({
      data: { organizationId, recurringEventId: null, stage, leadDays, channels: ['IN_APP'] },
    })
  }
})

afterAll(async () => {
  try {
    await prisma.notificationDelivery.deleteMany({ where: { occurrence: { vehicleId } } })
    await prisma.appointment.deleteMany({ where: { occurrence: { vehicleId } } })
    await prisma.eventOccurrence.deleteMany({ where: { vehicleId } })
    await prisma.notificationRule.deleteMany({ where: { organizationId } })
    await prisma.recurringEvent.deleteMany({ where: { vehicleId } })
    await prisma.myVehicle.deleteMany({ where: { id: vehicleId } })
    await prisma.user.deleteMany({ where: { id: userId } })
    await prisma.organization.deleteMany({ where: { id: organizationId } })
  } finally {
    await prisma.$disconnect()
  }
})

describe('a reminder switched off for one event', () => {
  it('follows the organisation defaults while the event has no own rules', async () => {
    const { occurrenceId } = await plannedEvent()
    expect(await scheduledStages(occurrenceId)).toEqual(['BOOKING', 'DEADLINE'])
  })

  it('drops the reminder that was already planned and keeps the others', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    expect(await scheduledStages(occurrenceId)).toEqual(['DEADLINE'])
  })

  it('stays off when the planner runs again', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    await prisma.$transaction((tx) => planDeliveries(tx, occurrenceId))
    expect(await scheduledStages(occurrenceId)).toEqual(['DEADLINE'])
  })

  it('plans nothing when every reminder of the event is off', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await saveRules(eventId, {
      rules: [rule('BOOKING', false), rule('APPOINTMENT', false), rule('DEADLINE', false)],
    })
    await prisma.$transaction((tx) => planDeliveries(tx, occurrenceId))
    expect(await scheduledStages(occurrenceId)).toEqual([])
  })

  it('is reported as inactive by the event endpoint', async () => {
    const { eventId } = await plannedEvent()
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    const response = await getEvent(
      new Request(`http://localhost/api/carcare/events/${eventId}`) as never,
      params(eventId),
    )
    const body = await response.json()
    const byStage = Object.fromEntries(
      body.rules.map((r: { stage: string; active: boolean }) => [r.stage, r.active]),
    )
    expect(byStage).toEqual({ BOOKING: false, DEADLINE: true })
    expect(
      body.upcomingNotifications.flatMap((n: { stages: string[] }) => n.stages ?? []),
    ).not.toContain('BOOKING')
  })

  it('comes back when the own rules are removed', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    await saveRules(eventId, { rules: [] })
    expect(await prisma.notificationRule.count({ where: { recurringEventId: eventId } })).toBe(0)
    expect(await scheduledStages(occurrenceId)).toEqual(['BOOKING', 'DEADLINE'])
  })

  it('keeps the own rules when a save carries no rules', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    await saveRules(eventId, { excludedRecipientIds: [] })
    expect(await prisma.notificationRule.count({ where: { recurringEventId: eventId } })).toBe(2)
    expect(await scheduledStages(occurrenceId)).toEqual(['DEADLINE'])
  })

  it('leaves a reminder that was already sent as it is', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await prisma.notificationDelivery.updateMany({
      where: { occurrenceId, stage: 'BOOKING' },
      data: { status: 'SENT', sentAt: new Date() },
    })
    await saveRules(eventId, { rules: [rule('BOOKING', false, 14), rule('DEADLINE', true, 3)] })
    const booking = await prisma.notificationDelivery.findMany({
      where: { occurrenceId, stage: 'BOOKING' },
    })
    expect(booking.map((d) => d.status)).toEqual(['SENT'])
  })

  it('drops the visit reminder of a booked appointment and re-arms it when switched on', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    await prisma.$transaction((tx) =>
      bookAppointment(tx, occurrenceId, { scheduledAt: new Date(Date.now() + 30 * DAY) }),
    )
    expect(await scheduledStages(occurrenceId)).toContain('APPOINTMENT')

    await saveRules(eventId, { rules: [rule('APPOINTMENT', false, 1)] })
    expect(await scheduledStages(occurrenceId)).not.toContain('APPOINTMENT')

    await saveRules(eventId, { rules: [rule('APPOINTMENT', true, 1)] })
    expect(await scheduledStages(occurrenceId)).toContain('APPOINTMENT')
  })
})

describe('planned reminders after a change', () => {
  it('moves the reminder when the lead time changes', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    const [before] = await scheduled(occurrenceId)
    await saveRules(eventId, { rules: [rule('BOOKING', true, 7), rule('DEADLINE', true, 3)] })
    const [after] = await scheduled(occurrenceId)
    expect(after.id).toBe(before.id)
    expect(daysBetween(before.scheduledFor, after.scheduledFor)).toBe(7)
  })

  it('moves the reminders when the due date changes', async () => {
    const { eventId, occurrenceId } = await plannedEvent()
    const before = await scheduled(occurrenceId)
    const response = await patchEvent(
      send(`/api/carcare/events/${eventId}`, 'PATCH', {
        dueDate: new Date(Date.now() + 90 * DAY).toISOString(),
      }),
      params(eventId),
    )
    expect(response.status).toBe(200)
    const after = await scheduled(occurrenceId)
    expect(after.map((d) => d.id)).toEqual(before.map((d) => d.id))
    for (const [index, delivery] of after.entries()) {
      const movedByDays =
        (delivery.scheduledFor.getTime() - before[index].scheduledFor.getTime()) / DAY
      expect(Math.round(movedByDays)).toBe(30)
    }
  })

  it('drops the planned reminder when it is switched off in the organisation defaults', async () => {
    const { occurrenceId } = await plannedEvent()
    await prisma.notificationRule.updateMany({
      where: { organizationId, recurringEventId: null, stage: 'BOOKING' },
      data: { active: false },
    })
    try {
      await prisma.$transaction((tx) => planDeliveries(tx, occurrenceId))
      expect(await scheduledStages(occurrenceId)).toEqual(['DEADLINE'])
    } finally {
      await prisma.notificationRule.updateMany({
        where: { organizationId, recurringEventId: null, stage: 'BOOKING' },
        data: { active: true },
      })
    }
  })

  it('moves the planned reminder when the lead time changes in the organisation defaults', async () => {
    const { occurrenceId } = await plannedEvent()
    const [before] = await scheduled(occurrenceId)
    await prisma.notificationRule.updateMany({
      where: { organizationId, recurringEventId: null, stage: 'BOOKING' },
      data: { leadDays: 10 },
    })
    try {
      await prisma.$transaction((tx) => planDeliveries(tx, occurrenceId))
      const [after] = await scheduled(occurrenceId)
      expect(daysBetween(before.scheduledFor, after.scheduledFor)).toBe(4)
    } finally {
      await prisma.notificationRule.updateMany({
        where: { organizationId, recurringEventId: null, stage: 'BOOKING' },
        data: { leadDays: 14 },
      })
    }
  })

  it('keeps a due repeat reminder that is still waiting to be sent', async () => {
    const { eventId, occurrenceId } = await plannedEvent(5)
    await prisma.notificationRule.create({
      data: {
        organizationId,
        recurringEventId: eventId,
        stage: 'BOOKING',
        leadDays: 14,
        channels: ['IN_APP'],
        repeatUntilActioned: true,
        repeatEveryDays: 3,
      },
    })
    const waiting = await prisma.notificationDelivery.create({
      data: {
        occurrenceId,
        recurringEventId: eventId,
        stage: 'BOOKING',
        channel: 'IN_APP',
        recipientUserId: userId,
        scheduledFor: new Date(Date.now() - 60 * 1000),
        status: 'SCHEDULED',
        dedupeKey: `${occurrenceId}:BOOKING:IN_APP:${userId}:1`,
      },
    })
    await prisma.$transaction((tx) => planDeliveries(tx, occurrenceId))
    const kept = await prisma.notificationDelivery.findUnique({ where: { id: waiting.id } })
    expect(kept?.status).toBe('SCHEDULED')
    expect(kept?.scheduledFor.getTime()).toBe(waiting.scheduledFor.getTime())
  })
})
