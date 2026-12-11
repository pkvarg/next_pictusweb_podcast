import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/carcare/apiAuth', () => ({ resolveCarCareSession: vi.fn() }))
vi.mock('@/db/db', () => ({
  default: {
    notificationDelivery: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}))

import prisma from '@/db/db'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { GET, POST, DELETE } from '@/app/api/carcare/notifications/inbox/route'

const session = vi.mocked(resolveCarCareSession)
const db = prisma as unknown as {
  notificationDelivery: Record<
    'findMany' | 'count' | 'updateMany' | 'deleteMany',
    ReturnType<typeof vi.fn>
  >
}

const req = (body?: unknown) =>
  new Request('http://localhost/api/carcare/notifications/inbox', {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any

const ownSent = { recipientUserId: 'u1', channel: 'IN_APP', status: 'SENT', dismissedAt: null }

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue({
    userId: 'u1',
    organizationId: 'org1',
    role: 'CLIENT',
    garageRole: 'OWNER',
    canModify: true,
  })
})

describe('DELETE /api/carcare/notifications/inbox', () => {
  it('dismisses the selected notifications instead of deleting the delivery rows', async () => {
    const res = await DELETE(req({ ids: ['d1', 'd2'] }))

    expect(await res.json()).toEqual({ ok: true, deleted: 1 })
    expect(db.notificationDelivery.deleteMany).not.toHaveBeenCalled()
    expect(db.notificationDelivery.updateMany).toHaveBeenCalledWith({
      where: { ...ownSent, id: { in: ['d1', 'd2'] } },
      data: { dismissedAt: expect.any(Date) },
    })
  })

  it('dismisses the whole inbox with all: true', async () => {
    await DELETE(req({ all: true }))

    expect(db.notificationDelivery.deleteMany).not.toHaveBeenCalled()
    expect(db.notificationDelivery.updateMany).toHaveBeenCalledWith({
      where: ownSent,
      data: { dismissedAt: expect.any(Date) },
    })
  })

  it('rejects an unauthenticated caller', async () => {
    session.mockResolvedValue(null)

    const res = await DELETE(req({ all: true }))

    expect(res.status).toBe(401)
    expect(db.notificationDelivery.updateMany).not.toHaveBeenCalled()
  })
})

describe('dismissed notifications', () => {
  it('are left out of the inbox list and the unread count', async () => {
    await GET()

    const listed = { ...ownSent, recurringEvent: { deletedAt: null } }
    expect(db.notificationDelivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: listed }),
    )
    expect(db.notificationDelivery.count).toHaveBeenCalledWith({
      where: { ...listed, readAt: null },
    })
  })

  it('are not marked read by "mark all read"', async () => {
    await POST(req({ all: true }))

    expect(db.notificationDelivery.updateMany).toHaveBeenCalledWith({
      where: { ...ownSent, readAt: null },
      data: { readAt: expect.any(Date) },
    })
  })
})
