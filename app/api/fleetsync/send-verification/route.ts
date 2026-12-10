import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { createHash, createHmac } from 'crypto'
import { rateLimit, rateLimitResponse, getClientIP } from '@/lib/rateLimit'
import { postToHono } from '@/lib/honoClient'
import { contactVerified, verificationSkipped } from '@/lib/contactVerification'

const OTP_SALT = process.env.OTP_SALT!
const SESSION_SECRET = process.env.VERIFICATION_SESSION_SECRET!
const EXPIRES_MINUTES = 10

function generateOTP(): string {
  const arr = new Uint32Array(1)
  crypto.getRandomValues(arr)
  return String(100000 + (arr[0] % 900000))
}

function hashCode(code: string, identifier: string): string {
  return createHash('sha256').update(`${code}:${identifier}:${OTP_SALT}`).digest('hex')
}

function createToken(identifier: string, purpose: string, expiresAt: number): string {
  const payload = `${identifier}:${purpose}:${expiresAt}`
  const sig = createHmac('sha256', SESSION_SECRET).update(payload).digest('hex')
  return Buffer.from(`${payload}:${sig}`).toString('base64url')
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

const SMS_PER_PHONE_PER_HOUR = 3
const SMS_TOTAL_PER_HOUR = 40

// Signup codes are sent one channel at a time. The email code goes out first; the SMS code
// only once that email has been confirmed, so the phone can never receive (and auto-fill) a
// code while the page is still asking for the email one, and nobody can make this server
// text arbitrary numbers without first proving an email address.
export async function POST(request: NextRequest) {
  try {
    const { email, phoneNumber, firstName, locale, channel } = await request.json()

    if (!email || typeof email !== 'string') {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }
    const sendPhone = channel === 'phone'
    if (sendPhone && (!phoneNumber || typeof phoneNumber !== 'string')) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 })
    }

    // Rate limit: 8 sends per IP per hour (email and SMS are separate requests)
    const ip = getClientIP(request.headers)
    const ipLimit = rateLimit({
      key: `send_verification:${ip}`,
      maxAttempts: 8,
      windowMs: 60 * 60 * 1000,
    })
    if (!ipLimit.success) return rateLimitResponse(ipLimit.retryAfterMs)

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
    const tooMany = () =>
      NextResponse.json(
        { error: 'Too many verification attempts. Please wait before requesting new codes.' },
        { status: 429 },
      )

    const expiresAt = Date.now() + EXPIRES_MINUTES * 60 * 1000
    const expiresAtDate = new Date(expiresAt)

    if (sendPhone) {
      if (!verificationSkipped() && !(await contactVerified('onboard_email', [email]))) {
        return NextResponse.json({ error: 'EMAIL_NOT_VERIFIED' }, { status: 403 })
      }

      const [perPhone, total] = await Promise.all([
        prisma.verificationCode.count({
          where: { userId: phoneNumber, purpose: 'onboard_phone', createdAt: { gte: hourAgo } },
        }),
        prisma.verificationCode.count({
          where: { purpose: 'onboard_phone', createdAt: { gte: hourAgo } },
        }),
      ])
      if (perPhone >= SMS_PER_PHONE_PER_HOUR) return tooMany()
      if (total >= SMS_TOTAL_PER_HOUR) {
        console.error('[send-verification] hourly SMS cap reached, refusing to send')
        return tooMany()
      }

      await prisma.verificationCode.deleteMany({
        where: { userId: phoneNumber, purpose: 'onboard_phone', usedAt: null },
      })

      const phoneCode = generateOTP()
      const phoneToken = createToken(phoneNumber, 'onboard_phone', expiresAt)
      await prisma.verificationCode.create({
        data: {
          userId: phoneNumber,
          purpose: 'onboard_phone',
          codeHash: hashCode(phoneCode, phoneNumber),
          tokenHash: hashToken(phoneToken),
          expiresAt: expiresAtDate,
        },
      })

      await postToHono('send-otp-sms', {
        phone: phoneNumber,
        code: phoneCode,
        purpose: 'verify',
        locale: locale || 'sk',
      })

      return NextResponse.json({
        success: true,
        message: 'Verification code sent',
        phoneToken,
        expiresIn: EXPIRES_MINUTES * 60,
      })
    }

    // Rate limit: max 4 email codes in the last hour per email
    const recentCount = await prisma.verificationCode.count({
      where: { userId: email, purpose: 'onboard_email', createdAt: { gte: hourAgo } },
    })
    if (recentCount >= 4) return tooMany()

    await prisma.verificationCode.deleteMany({
      where: { userId: email, purpose: 'onboard_email', usedAt: null },
    })

    const emailCode = generateOTP()
    const emailToken = createToken(email, 'onboard_email', expiresAt)
    await prisma.verificationCode.create({
      data: {
        userId: email, // the email is the identifier during onboarding (no user id yet)
        purpose: 'onboard_email',
        codeHash: hashCode(emailCode, email),
        tokenHash: hashToken(emailToken),
        expiresAt: expiresAtDate,
      },
    })

    await postToHono('send-otp-email', {
      email,
      firstName: firstName || 'Zákazník',
      code: emailCode,
      purpose: 'email',
      locale: locale || 'sk',
    })

    return NextResponse.json({
      success: true,
      message: 'Verification code sent',
      emailToken,
      expiresIn: EXPIRES_MINUTES * 60,
    })
  } catch (error: any) {
    console.error('Send verification error:', error)
    return NextResponse.json({ error: 'Failed to send verification codes' }, { status: 500 })
  }
}
