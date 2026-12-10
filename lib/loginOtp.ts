import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto'
import prisma from '@/db/db'
import { rateLimit } from './rateLimit'
import { postToHono } from './honoClient'

// Second factor of the password login. Everything here runs inside the credentials
// provider's authorize(), so a session is only ever issued after the one-time code (or a
// trusted device) has been checked on the server.

const PURPOSE = '2fa_login'
const EXPIRES_MINUTES = 10
const MAX_SENDS_PER_15_MIN = 3
const MAX_ATTEMPTS_PER_CODE = 5
const LOCKOUT = { maxAttempts: 7, windowMs: 60 * 60 * 1000 }
export const TRUST_DAYS = 10
export const DEVICE_TRUST_COOKIE = '__device_trust'

const otpSalt = () => process.env.OTP_SALT!
const sessionSecret = () => process.env.VERIFICATION_SESSION_SECRET!

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

const hashCode = (code: string, userId: string) => sha256(`${code}:${userId}:${otpSalt()}`)

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function signToken(userId: string, expiresAt: number): string {
  const payload = `${userId}:${PURPOSE}:${expiresAt}`
  const sig = createHmac('sha256', sessionSecret()).update(payload).digest('hex')
  return Buffer.from(`${payload}:${sig}`).toString('base64url')
}

function tokenBelongsTo(token: string, userId: string): boolean {
  try {
    const decoded = Buffer.from(token, 'base64url').toString()
    const lastColon = decoded.lastIndexOf(':')
    const payload = decoded.slice(0, lastColon)
    const expected = createHmac('sha256', sessionSecret()).update(payload).digest('hex')
    if (!sameString(decoded.slice(lastColon + 1), expected)) return false
    const parts = payload.split(':')
    if (Date.now() > Number(parts[parts.length - 1])) return false
    return parts[parts.length - 2] === PURPOSE && parts.slice(0, -2).join(':') === userId
  } catch {
    return false
  }
}

function generateCode(): string {
  const arr = new Uint32Array(1)
  crypto.getRandomValues(arr)
  return String(100000 + (arr[0] % 900000))
}

// Dev switch: both flags are needed, so a public build flag alone can never turn the second
// factor off in production.
export function secondFactorSkipped(): boolean {
  return (
    process.env.NEXT_PUBLIC_SKIP_VERIFICATION === 'true' &&
    process.env.SKIP_VERIFICATION_ALLOWED === 'true'
  )
}

export type IssueResult =
  { ok: true; verificationToken: string } | { ok: false; reason: 'RATE_LIMITED' | 'SEND_FAILED' }

export async function issueLoginCode(
  user: { id: string; email: string; firstName: string | null },
  context: { locale?: string; userAgent?: string; ipAddress?: string },
): Promise<IssueResult> {
  const recentCount = await prisma.verificationCode.count({
    where: {
      userId: user.id,
      purpose: PURPOSE,
      createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
    },
  })
  if (recentCount >= MAX_SENDS_PER_15_MIN) return { ok: false, reason: 'RATE_LIMITED' }

  await prisma.verificationCode.deleteMany({
    where: { userId: user.id, purpose: PURPOSE, usedAt: null },
  })

  const expiresAt = Date.now() + EXPIRES_MINUTES * 60 * 1000
  const code = generateCode()
  const verificationToken = signToken(user.id, expiresAt)

  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: PURPOSE,
      codeHash: hashCode(code, user.id),
      tokenHash: sha256(verificationToken),
      expiresAt: new Date(expiresAt),
    },
  })

  try {
    const res = await postToHono('send-otp-email', {
      email: user.email,
      firstName: user.firstName || 'Zákazník',
      code,
      purpose: '2fa',
      locale: ['sk', 'en', 'de', 'hu'].includes(context.locale ?? '') ? context.locale : 'sk',
      ipAddress: context.ipAddress || 'neznáma',
      userAgent: (context.userAgent || 'neznámy').slice(0, 500),
    })
    if (!res.ok) throw new Error(`send-otp-email responded ${res.status}`)
  } catch (error) {
    console.error('Login code email failed:', error)
    return { ok: false, reason: 'SEND_FAILED' }
  }

  return { ok: true, verificationToken }
}

export type VerifyResult = 'OK' | 'INVALID' | 'TOO_MANY'

export async function verifyLoginCode(
  userId: string,
  verificationToken: string,
  code: string,
): Promise<VerifyResult> {
  const lockoutKey = `verify_2fa:${userId}`
  if (!rateLimit({ key: lockoutKey, ...LOCKOUT, checkOnly: true }).success) return 'TOO_MANY'

  if (!tokenBelongsTo(verificationToken, userId)) return 'INVALID'

  const record = await prisma.verificationCode.findUnique({
    where: { tokenHash: sha256(verificationToken) },
  })
  if (
    !record ||
    record.userId !== userId ||
    record.usedAt ||
    record.expiresAt < new Date() ||
    record.purpose !== PURPOSE
  ) {
    return 'INVALID'
  }

  await prisma.verificationCode.update({
    where: { id: record.id },
    data: { attempts: { increment: 1 } },
  })

  if (record.attempts + 1 > MAX_ATTEMPTS_PER_CODE) {
    rateLimit({ key: lockoutKey, ...LOCKOUT })
    return 'TOO_MANY'
  }

  if (!sameString(record.codeHash, hashCode(code, userId))) {
    rateLimit({ key: lockoutKey, ...LOCKOUT })
    return 'INVALID'
  }

  await prisma.verificationCode.update({ where: { id: record.id }, data: { usedAt: new Date() } })
  return 'OK'
}

export function deviceTokenFromCookieHeader(
  cookieHeader: string | null | undefined,
): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === DEVICE_TRUST_COOKIE) return decodeURIComponent(rest.join('=')) || null
  }
  return null
}

// A device the user chose to trust after an earlier code; each use extends the trust.
export async function isTrustedDevice(
  userId: string,
  deviceToken: string | null,
): Promise<boolean> {
  if (!deviceToken) return false
  const record = await prisma.trustedDevice.findFirst({
    where: { userId, deviceHash: sha256(deviceToken), expiresAt: { gt: new Date() } },
  })
  if (!record) return false

  await prisma.trustedDevice.update({
    where: { id: record.id },
    data: { expiresAt: new Date(Date.now() + TRUST_DAYS * 24 * 60 * 60 * 1000) },
  })
  return true
}

export async function trustDevice(
  userId: string,
  context: { userAgent?: string | null; ipAddress?: string | null },
): Promise<string> {
  const deviceToken = randomUUID()
  await prisma.trustedDevice.create({
    data: {
      userId,
      deviceHash: sha256(deviceToken),
      userAgent: context.userAgent ? context.userAgent.slice(0, 500) : null,
      ipAddress: context.ipAddress ? context.ipAddress.slice(0, 45) : null,
      expiresAt: new Date(Date.now() + TRUST_DAYS * 24 * 60 * 60 * 1000),
    },
  })
  return deviceToken
}

// Fingerprint of the stored password hash. It is kept in the session token so that changing
// or resetting the password ends every session that was opened with the old one.
export function passwordFingerprint(passwordHash: string | null | undefined): string {
  return sha256(passwordHash ?? '').slice(0, 16)
}
