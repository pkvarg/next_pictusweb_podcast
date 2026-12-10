import { describe, it, expect, beforeEach, vi } from 'vitest'
import bcrypt from 'bcryptjs'

vi.mock('@/lib/honoClient', () => ({ postToHono: vi.fn() }))
vi.mock('@/db/db', () => ({
  default: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    organization: { findUnique: vi.fn() },
    verificationCode: {
      count: vi.fn(),
      deleteMany: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    trustedDevice: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
  },
}))

import prisma from '@/db/db'
import { postToHono } from '@/lib/honoClient'
import { authOptions } from '@/lib/auth'
import { passwordFingerprint } from '@/lib/loginOtp'

const db = prisma as any
const credentialsProvider = authOptions.providers[0] as any
const authorize = (credentials: Record<string, string>, cookie = '') =>
  credentialsProvider.options.authorize(
    { username: 'jana@firma.sk', password: 'correct horse', ...credentials },
    { headers: { cookie, 'user-agent': 'vitest' } },
  )

const PASSWORD_HASH = bcrypt.hashSync('correct horse', 4)
const USER = {
  id: 'user-1',
  email: 'jana@firma.sk',
  firstName: 'Jana',
  lastName: 'Nováková',
  password: PASSWORD_HASH,
  loginProvider: 'credentials',
  image: null,
}

const sentCode = () => vi.mocked(postToHono).mock.calls.at(-1)![1] as { code: string }
const storedCode = () => db.verificationCode.create.mock.calls.at(-1)![0].data

async function requestCode(): Promise<string> {
  const error = await authorize({}).catch((e: Error) => e)
  return (error as Error).message.replace('2FA_REQUIRED:', '')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NEXT_PUBLIC_SKIP_VERIFICATION', 'false')
  vi.stubEnv('OTP_SALT', 'test-salt')
  vi.stubEnv('VERIFICATION_SESSION_SECRET', 'test-secret')
  db.user.findUnique.mockResolvedValue(USER)
  db.verificationCode.count.mockResolvedValue(0)
  db.trustedDevice.findFirst.mockResolvedValue(null)
  vi.mocked(postToHono).mockResolvedValue(new Response('{}'))
})

describe('password login', () => {
  it('opens no session with the password alone: it emails a code and asks for it', async () => {
    await expect(authorize({})).rejects.toThrow(/^2FA_REQUIRED:/)

    expect(postToHono).toHaveBeenCalledWith(
      'send-otp-email',
      expect.objectContaining({ email: 'jana@firma.sk', purpose: '2fa' }),
    )
    expect(db.user.update).not.toHaveBeenCalled()
  })

  it('rejects a wrong password before any code is sent', async () => {
    expect(await authorize({ password: 'wrong' })).toBeNull()
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('signs in with the password plus the emailed code', async () => {
    const verificationToken = await requestCode()
    db.verificationCode.findUnique.mockResolvedValue({ id: 'vc-1', attempts: 0, ...storedCode() })

    const user = await authorize({ verificationToken, code: sentCode().code })

    expect(user).toMatchObject({ id: 'user-1', secondFactor: 'code' })
    expect(db.verificationCode.update).toHaveBeenCalledWith({
      where: { id: 'vc-1' },
      data: { usedAt: expect.any(Date) },
    })
  })

  it('rejects a wrong code', async () => {
    const verificationToken = await requestCode()
    db.verificationCode.findUnique.mockResolvedValue({ id: 'vc-1', attempts: 0, ...storedCode() })

    await expect(authorize({ verificationToken, code: '000000' })).rejects.toThrow('2FA_INVALID')
  })

  it('rejects a code that was issued for a different user', async () => {
    const verificationToken = await requestCode()
    const code = sentCode().code
    const issued = storedCode()
    db.verificationCode.findUnique.mockResolvedValue({ id: 'vc-1', attempts: 0, ...issued })
    db.user.findUnique.mockResolvedValue({ ...USER, id: 'user-2', email: 'other@firma.sk' })

    await expect(authorize({ verificationToken, code })).rejects.toThrow('2FA_INVALID')
  })

  it('rejects a code that was already used', async () => {
    const verificationToken = await requestCode()
    db.verificationCode.findUnique.mockResolvedValue({
      id: 'vc-1',
      attempts: 1,
      ...storedCode(),
      usedAt: new Date(),
    })

    await expect(authorize({ verificationToken, code: sentCode().code })).rejects.toThrow(
      '2FA_INVALID',
    )
  })

  it('stops after five tries on one code', async () => {
    const verificationToken = await requestCode()
    db.verificationCode.findUnique.mockResolvedValue({ id: 'vc-1', attempts: 5, ...storedCode() })

    await expect(authorize({ verificationToken, code: sentCode().code })).rejects.toThrow(
      '2FA_TOO_MANY',
    )
  })

  it('does not send more than three codes in 15 minutes', async () => {
    db.verificationCode.count.mockResolvedValue(3)

    await expect(authorize({})).rejects.toThrow('2FA_RATE_LIMITED')
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('skips the code on a device the user trusted earlier', async () => {
    db.trustedDevice.findFirst.mockResolvedValue({ id: 'td-1' })

    const user = await authorize({}, 'other=1; __device_trust=device-token')

    expect(user).toMatchObject({ id: 'user-1', secondFactor: 'device' })
    expect(postToHono).not.toHaveBeenCalled()
  })

  it('needs both dev flags to skip the code', async () => {
    vi.stubEnv('NEXT_PUBLIC_SKIP_VERIFICATION', 'true')
    vi.stubEnv('SKIP_VERIFICATION_ALLOWED', 'false')
    await expect(authorize({})).rejects.toThrow(/^2FA_REQUIRED:/)

    vi.stubEnv('SKIP_VERIFICATION_ALLOWED', 'true')
    expect(await authorize({})).toMatchObject({ secondFactor: 'skipped' })
  })
})

describe('session re-check', () => {
  const jwt = (token: Record<string, unknown>) => authOptions.callbacks.jwt({ token })
  const TOKEN = {
    id: 'user-1',
    email: 'jana@firma.sk',
    role: 'CLIENT',
    pwv: passwordFingerprint(PASSWORD_HASH),
  }
  const DB_USER = {
    id: 'user-1',
    role: 'CLIENT',
    active: true,
    deletedAt: null,
    password: PASSWORD_HASH,
    organizationId: 'org-1',
    isFleetManager: false,
  }

  beforeEach(() => {
    db.user.findUnique.mockResolvedValue(DB_USER)
    db.organization.findUnique.mockResolvedValue({ deletedAt: null, product: 'FLEETSYNC' })
  })

  it('keeps a valid session and follows role and fleet manager changes', async () => {
    db.user.findUnique.mockResolvedValue({ ...DB_USER, role: 'ADMIN', isFleetManager: true })

    const token = await jwt({ ...TOKEN })

    expect(token).toMatchObject({ role: 'ADMIN', isFleetManager: true, organizationId: 'org-1' })
    expect(token.invalid).toBeUndefined()
  })

  it.each([
    ['deleted', { deletedAt: new Date() }],
    ['deactivated', { active: false }],
    ['given a new password', { password: 'another-hash' }],
  ])('ends the session of a user who was %s', async (_label, change) => {
    db.user.findUnique.mockResolvedValue({ ...DB_USER, ...change })

    const token = await jwt({ ...TOKEN })

    expect(token.invalid).toBe(true)
    expect(await authOptions.callbacks.session({ session: { user: {} }, token })).toEqual({})
  })

  it('ends the session when the user no longer exists', async () => {
    db.user.findUnique.mockResolvedValue(null)

    expect((await jwt({ ...TOKEN })).invalid).toBe(true)
  })

  it('lets an admin keep impersonating a deactivated user', async () => {
    db.user.findUnique.mockResolvedValue({ ...DB_USER, active: false })

    expect((await jwt({ ...TOKEN, impersonatedBy: 'admin-1' })).invalid).toBeUndefined()
  })

  it('adopts the current password for sessions issued before this check existed', async () => {
    const token = await jwt({ id: 'user-1', email: 'jana@firma.sk' })

    expect(token.invalid).toBeUndefined()
    expect(token.pwv).toBe(passwordFingerprint(PASSWORD_HASH))
  })
})
