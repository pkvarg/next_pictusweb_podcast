import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/lib/adminGuard', () => ({ isAdminSession: vi.fn() }))
vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/honoClient', () => ({ postToHono: vi.fn() }))
vi.mock('@/lib/ipReputation', () => ({
  getAllBannedIPs: vi.fn().mockResolvedValue([]),
  getStats: vi.fn().mockResolvedValue({}),
  clearAllBans: vi.fn(),
  recordViolation: vi.fn(),
}))
vi.mock('@/lib/tier-limits', () => ({
  checkTierLimit: vi.fn(),
  TierLimitError: class TierLimitError extends Error {},
}))
vi.mock('@/lib/carcare/garage', () => ({
  listAccessibleVehicleIds: vi.fn().mockResolvedValue(['v1', 'v2']),
}))
vi.mock('@/lib/notificationLimits', () => ({ resolveNotificationLimit: vi.fn(() => 0) }))
vi.mock('@/lib/organization-delete', () => ({
  softDeleteOrganization: vi.fn(),
  hardDeleteOrganization: vi.fn(),
}))
vi.mock('@/db/db', () => {
  const model = () => ({
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn().mockResolvedValue(null),
    findFirst: vi.fn().mockResolvedValue(null),
    update: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn().mockResolvedValue(0),
  })
  return {
    default: {
      contactLog: model(),
      tier: model(),
      organization: model(),
      user: model(),
      myVehicle: model(),
      $transaction: vi.fn(),
    },
  }
})

import prisma from '@/db/db'
import { getServerSession } from 'next-auth'
import { isAdminSession } from '@/lib/adminGuard'
import { clearAllBans, getAllBannedIPs } from '@/lib/ipReputation'
import { postToHono } from '@/lib/honoClient'
import { GET as listContactLogs } from '@/app/api/contact-logs/route'
import { POST as markSpam } from '@/app/api/contact-logs/[id]/mark-spam/route'
import { GET as listBans, DELETE as clearBans } from '@/app/api/ip-bans/route'
import { GET as listTiers, PUT as updateTier } from '@/app/api/tiers/route'
import { POST as sendReleaseNotes } from '@/app/api/admin/release-notes/send/route'
import { GET as download } from '@/app/api/download/route'
import { GET as storage } from '@/app/api/storage/[...path]/route'
import { GET as listOrganizations } from '@/app/api/organizations/route'
import { GET as benefitStats } from '@/app/api/fleetsync/benefit-stats/route'
import { POST as benefitRevoke } from '@/app/api/fleetsync/benefit-revoke/route'
import { GET as listVehicles } from '@/app/api/my-vehicles/route'

const admin = vi.mocked(isAdminSession)
const session = vi.mocked(getServerSession)
const db = prisma as any

const req = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init) as any
const json = (url: string, method: string, body: unknown) =>
  req(url, { method, body: JSON.stringify(body) })
const signIn = (user: Record<string, unknown> | null) =>
  session.mockResolvedValue(user ? ({ user } as any) : null)

beforeEach(() => {
  vi.clearAllMocks()
  admin.mockResolvedValue(false)
  signIn(null)
  vi.stubGlobal('fetch', vi.fn())
})

describe('admin-only endpoints without an admin session', () => {
  it('do not list contact form submissions', async () => {
    expect((await listContactLogs(req('/api/contact-logs'))).status).toBe(403)
    expect(db.contactLog.findMany).not.toHaveBeenCalled()
  })

  it('do not mark a contact as spam', async () => {
    const res = await markSpam(req('/api/contact-logs/c1/mark-spam', { method: 'POST' }), {
      params: Promise.resolve({ id: 'c1' }),
    })

    expect(res.status).toBe(403)
    expect(db.contactLog.findUnique).not.toHaveBeenCalled()
  })

  it('do not list or clear IP bans', async () => {
    expect((await listBans(req('/api/ip-bans'))).status).toBe(403)
    expect((await clearBans(req('/api/ip-bans', { method: 'DELETE' }))).status).toBe(403)
    expect(getAllBannedIPs).not.toHaveBeenCalled()
    expect(clearAllBans).not.toHaveBeenCalled()
  })

  it('do not list or change tiers and their Stripe prices', async () => {
    expect((await listTiers(req('/api/tiers'))).status).toBe(403)
    const res = await updateTier(json('/api/tiers', 'PUT', { id: 't1', pricePerVehicle: 0 }))

    expect(res.status).toBe(403)
    expect(db.tier.update).not.toHaveBeenCalled()
  })

  it('do not send release-note emails', async () => {
    const res = await sendReleaseNotes(
      json('/api/admin/release-notes/send', 'POST', {
        subject: 's',
        htmlContent: '<b>x</b>',
        organizationIds: ['o1'],
      }),
    )

    expect(res.status).toBe(403)
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('do not fetch a caller-supplied URL', async () => {
    const res = await download(req('/api/download?url=https://example.com/a.mp3'))

    expect(res.status).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('GET /api/download as an admin', () => {
  beforeEach(() => admin.mockResolvedValue(true))

  it('always answers with a binary attachment, whatever the upstream content type', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('<script>alert(1)</script>', { headers: { 'content-type': 'text/html' } }),
    )

    const res = await download(req('/api/download?url=https://example.com/x.html&filename=a"b.mp3'))

    expect(res.headers.get('content-type')).toBe('application/octet-stream')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="a_b.mp3"')
  })

  it.each(['file:///etc/passwd', 'ftp://example.com/a', 'not a url'])('rejects %s', async (url) => {
    const res = await download(req(`/api/download?url=${encodeURIComponent(url)}`))

    expect(res.status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('GET /api/storage/[...path]', () => {
  const get = (segments: string[]) =>
    storage(req('/api/storage/x'), { params: Promise.resolve({ path: segments }) })

  it.each([
    [['../../package.json']],
    [['..', '..', 'package.json']],
    [['mp3s', '../../../.env']],
    [['../storage-sibling/secret']],
    [['/etc/passwd']],
  ])('does not serve %j from outside public/storage', async (segments) => {
    expect((await get(segments)).status).toBe(404)
  })
})

describe('GET /api/organizations', () => {
  it('rejects an anonymous caller', async () => {
    expect((await listOrganizations(req('/api/organizations'))).status).toBe(401)
    expect(db.organization.findMany).not.toHaveBeenCalled()
  })

  it('gives a client only its own organization, whatever it asks for', async () => {
    signIn({ id: 'u1', organizationId: 'own-org' })

    await listOrganizations(req('/api/organizations?id=other-org&includeDeleted=true'))

    expect(db.organization.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'own-org', deletedAt: null } }),
    )
  })

  it('lets an admin list every organization', async () => {
    admin.mockResolvedValue(true)

    await listOrganizations(req('/api/organizations?includeDeleted=true'))

    expect(db.organization.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }))
  })
})

describe('benefit user endpoints', () => {
  const stats = () => benefitStats(req('/api/fleetsync/benefit-stats?organizationId=parent-org'))
  const revoke = () =>
    benefitRevoke(
      json('/api/fleetsync/benefit-revoke', 'POST', { userId: 'u2', organizationId: 'parent-org' }),
    )

  it('reject an anonymous caller', async () => {
    expect((await stats()).status).toBe(403)
    expect((await revoke()).status).toBe(403)
    expect(db.user.findMany).not.toHaveBeenCalled()
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it('reject the fleet manager of another organization', async () => {
    signIn({ id: 'u1', organizationId: 'other-org', isFleetManager: true })

    expect((await stats()).status).toBe(403)
    expect((await revoke()).status).toBe(403)
  })

  it('reject an ordinary user of the parent organization', async () => {
    signIn({ id: 'u1', organizationId: 'parent-org', isFleetManager: false })

    expect((await stats()).status).toBe(403)
    expect((await revoke()).status).toBe(403)
  })

  it('let the parent organization’s fleet manager read the stats', async () => {
    signIn({ id: 'u1', organizationId: 'parent-org', isFleetManager: true })

    expect((await stats()).status).toBe(200)
  })
})

describe('GET /api/my-vehicles', () => {
  beforeEach(() => {
    signIn({ id: 'u1' })
    db.user.findUnique.mockResolvedValue({ organizationId: 'own-org' })
  })

  it.each(['all', 'other-org'])(
    'ignores organizationId=%s from a non-admin and returns the caller’s own vehicles',
    async (organizationId) => {
      await listVehicles(req(`/api/my-vehicles?organizationId=${organizationId}`))

      expect(db.myVehicle.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletedAt: null, organizationId: 'own-org', id: { in: ['v1', 'v2'] } },
        }),
      )
    },
  )

  it('lets an admin look into another organization', async () => {
    admin.mockResolvedValue(true)

    await listVehicles(req('/api/my-vehicles?organizationId=other-org'))

    expect(db.myVehicle.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, organizationId: 'other-org' } }),
    )
  })
})
