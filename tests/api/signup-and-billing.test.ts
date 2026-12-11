import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.hoisted(() => {
  process.env.OTP_SALT = 'test-salt'
  process.env.VERIFICATION_SESSION_SECRET = 'test-secret'
})

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('next-auth/jwt', () => ({ getToken: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/honoClient', () => ({ postToHono: vi.fn(async () => new Response('{}')) }))
vi.mock('@/lib/stripe', () => ({
  stripe: {
    checkout: { sessions: { create: vi.fn() } },
    subscriptions: { retrieve: vi.fn(), update: vi.fn(), cancel: vi.fn() },
  },
  getStripePriceId: vi.fn(),
}))
vi.mock('@/lib/subscription-status', () => ({ isExpired: vi.fn(() => false) }))
vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  getClientIP: vi.fn(() => '203.0.113.7'),
}))
vi.mock('@/db/db', () => ({
  default: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    tier: { findUnique: vi.fn() },
    organization: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    pendingOnboarding: { deleteMany: vi.fn(), create: vi.fn() },
    verificationCode: {
      findFirst: vi.fn(),
      count: vi.fn(),
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    garageMembership: { findMany: vi.fn(), count: vi.fn() },
    trustedDevice: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import prisma from '@/db/db'
import { getServerSession } from 'next-auth'
import { getToken } from 'next-auth/jwt'
import { postToHono } from '@/lib/honoClient'
import { stripe } from '@/lib/stripe'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { POST as onboardFree } from '@/app/api/fleetsync/onboard-free/route'
import { POST as createCheckout } from '@/app/api/fleetsync/create-checkout/route'
import { POST as sendVerification } from '@/app/api/fleetsync/send-verification/route'
import { POST as upgrade } from '@/app/api/organizations/upgrade/route'
import { POST as updateVehicles } from '@/app/api/organizations/update-vehicles/route'
import { POST as activateSubscription } from '@/app/api/organizations/activate-subscription/route'
import { POST as trustThisDevice } from '@/app/api/auth/trust-device/route'

const db = prisma as any
const post = (url: string, body: unknown = {}) =>
  new Request(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body) }) as any

const SIGNUP = {
  organizationName: 'Firma s.r.o.',
  firstName: 'Jana',
  lastName: 'Nováková',
  email: 'jana@firma.sk',
  password: 'long-enough-password',
  phoneNumber: '+421900123456',
  country: 'SK',
  tier: 'BASIC',
  billingInterval: 'monthly',
  purchasedVehicles: 2,
}

// Which signup codes the database says were confirmed.
function confirmed(...purposes: string[]) {
  db.verificationCode.findFirst.mockImplementation(async ({ where }: any) =>
    purposes.includes(where.purpose) ? { id: 'vc' } : null,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NEXT_PUBLIC_SKIP_VERIFICATION', 'false')
  db.user.findUnique.mockResolvedValue(null)
  db.tier.findUnique.mockResolvedValue({ id: 'tier-1', usersLimit: 1, notificationsLimit: 10 })
  db.verificationCode.count.mockResolvedValue(0)
  confirmed()
})

describe('signup without confirmed contact details', () => {
  it('free signup is refused until the email code was confirmed', async () => {
    const res = await onboardFree(post('/api/fleetsync/onboard-free', SIGNUP))

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'EMAIL_NOT_VERIFIED' })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('free signup is refused for a Slovak number without a confirmed SMS code', async () => {
    confirmed('onboard_email')

    const res = await onboardFree(post('/api/fleetsync/onboard-free', SIGNUP))

    expect(await res.json()).toEqual({ error: 'PHONE_NOT_VERIFIED' })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('free signup stores a foreign number that was not confirmed as unverified', async () => {
    confirmed('onboard_email')
    const tx = {
      organization: { create: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      user: {
        create: vi.fn().mockResolvedValue({ id: 'u1', email: SIGNUP.email, firstName: 'Jana' }),
      },
    }
    db.$transaction.mockImplementation(async (run: any) => run(tx))

    const res = await onboardFree(
      post('/api/fleetsync/onboard-free', { ...SIGNUP, phoneNumber: '+4915112345678' }),
    )

    expect(res.status).toBeLessThan(300)
    expect(tx.user.create.mock.calls[0][0].data).toMatchObject({
      phoneNumber: '+4915112345678',
      phoneVerified: null,
    })
  })

  it('signup without a country code from the list is refused', async () => {
    confirmed('onboard_email', 'onboard_phone')

    const typed = await onboardFree(
      post('/api/fleetsync/onboard-free', { ...SIGNUP, country: 'Slovensko' }),
    )
    const missing = await onboardFree(
      post('/api/fleetsync/onboard-free', { ...SIGNUP, country: undefined }),
    )
    const paid = await createCheckout(
      post('/api/fleetsync/create-checkout', { ...SIGNUP, country: 'XX' }),
    )

    expect(await typed.json()).toEqual({ error: 'INVALID_COUNTRY' })
    expect(missing.status).toBe(400)
    expect(await paid.json()).toEqual({ error: 'INVALID_COUNTRY' })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('free signup stores the organisation country as an upper-case code', async () => {
    confirmed('onboard_email')
    const tx = {
      organization: { create: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      user: {
        create: vi.fn().mockResolvedValue({ id: 'u1', email: SIGNUP.email, firstName: 'Jana' }),
      },
    }
    db.$transaction.mockImplementation(async (run: any) => run(tx))

    await onboardFree(
      post('/api/fleetsync/onboard-free', {
        ...SIGNUP,
        phoneNumber: '+4915112345678',
        country: ' cz ',
      }),
    )

    expect(tx.organization.create.mock.calls[0][0].data.country).toBe('CZ')
  })

  it('paid signup is refused before it touches anyone’s pending signup', async () => {
    const res = await createCheckout(post('/api/fleetsync/create-checkout', SIGNUP))

    expect(res.status).toBe(403)
    expect(db.pendingOnboarding.deleteMany).not.toHaveBeenCalled()
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled()
  })
})

describe('signup verification codes', () => {
  const send = (body: Record<string, unknown>) =>
    sendVerification(post('/api/fleetsync/send-verification', { email: SIGNUP.email, ...body }))

  it('sends only the email code first, never an SMS', async () => {
    const res = await send({ channel: 'email', phoneNumber: SIGNUP.phoneNumber })

    expect(res.status).toBe(200)
    expect(vi.mocked(postToHono).mock.calls.map(([endpoint]) => endpoint)).toEqual([
      'send-otp-email',
    ])
  })

  it('does not text a number before the email was confirmed', async () => {
    const res = await send({ channel: 'phone', phoneNumber: SIGNUP.phoneNumber })

    expect(res.status).toBe(403)
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('texts the number once the email was confirmed', async () => {
    confirmed('onboard_email')

    const res = await send({ channel: 'phone', phoneNumber: SIGNUP.phoneNumber })

    expect(res.status).toBe(200)
    expect(vi.mocked(postToHono).mock.calls.map(([endpoint]) => endpoint)).toEqual(['send-otp-sms'])
  })

  it('stops after three texts to one number within an hour', async () => {
    confirmed('onboard_email')
    db.verificationCode.count.mockImplementation(async ({ where }: any) => (where.userId ? 3 : 3))

    const res = await send({ channel: 'phone', phoneNumber: SIGNUP.phoneNumber })

    expect(res.status).toBe(429)
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('stops texting altogether when the hourly total is reached', async () => {
    confirmed('onboard_email')
    db.verificationCode.count.mockImplementation(async ({ where }: any) => (where.userId ? 0 : 40))

    const res = await send({ channel: 'phone', phoneNumber: SIGNUP.phoneNumber })

    expect(res.status).toBe(429)
    expect(postToHono).not.toHaveBeenCalled()
  })
})

describe('billing endpoints', () => {
  it.each([
    [
      'upgrade',
      upgrade,
      { targetTier: 'BUSINESS', billingInterval: 'monthly', purchasedVehicles: 100 },
    ],
    ['update-vehicles', updateVehicles, { vehicleCount: 50 }],
    ['activate-subscription', activateSubscription, { billingInterval: 'monthly' }],
  ])('%s is refused for a user who is not a fleet manager', async (name, handler, body) => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: 'u1', organizationId: 'org-1', isFleetManager: false },
    } as any)

    const res = await handler(post(`/api/organizations/${name}`, body))

    expect(res.status).toBe(403)
    expect(db.organization.findUnique).not.toHaveBeenCalled()
    expect(stripe.subscriptions.update).not.toHaveBeenCalled()
  })
})

describe('garage session', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'u1' } } as any)
    db.user.findUnique.mockResolvedValue({ id: 'u1', organizationId: 'org-1', role: 'CLIENT' })
    db.garageMembership.findMany.mockResolvedValue([])
  })

  it('treats the user of an organization that never shared its garage as the owner', async () => {
    db.garageMembership.count.mockResolvedValue(0)

    expect(await resolveCarCareSession()).toMatchObject({
      organizationId: 'org-1',
      garageRole: 'OWNER',
      canModify: true,
    })
  })

  it('gives no garage to a user who was removed from a shared garage', async () => {
    db.garageMembership.count.mockResolvedValue(2)

    expect((await resolveCarCareSession())?.organizationId).toBeNull()
  })
})

describe('POST /api/auth/trust-device', () => {
  const call = () => trustThisDevice(post('/api/auth/trust-device'))

  it('needs a session', async () => {
    vi.mocked(getToken).mockResolvedValue(null)

    expect((await call()).status).toBe(401)
  })

  it('refuses a session that was not just confirmed with a code', async () => {
    vi.mocked(getToken).mockResolvedValue({ id: 'u1' } as any)
    expect((await call()).status).toBe(403)

    vi.mocked(getToken).mockResolvedValue({ id: 'u1', otpAt: Date.now() - 11 * 60 * 1000 } as any)
    expect((await call()).status).toBe(403)
    expect(db.trustedDevice.create).not.toHaveBeenCalled()
  })

  it('remembers the device right after a login confirmed with a code', async () => {
    vi.mocked(getToken).mockResolvedValue({ id: 'u1', otpAt: Date.now() - 1000 } as any)

    const res = await call()

    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toMatch(/^__device_trust=.+HttpOnly/i)
    expect(db.trustedDevice.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1' }),
    })
  })
})
