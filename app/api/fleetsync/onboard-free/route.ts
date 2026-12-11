import { normalizeCountryCode } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { toE164 } from '@/lib/phone'
import prisma from '@/db/db'
import bcrypt from 'bcryptjs'
import { rateLimit, rateLimitResponse, getClientIP } from '@/lib/rateLimit'
import { postToHono } from '@/lib/honoClient'
import { signupVerification } from '@/lib/contactVerification'

export async function POST(request: NextRequest) {
  try {
    // Rate limit: 3 per IP per hour
    const ip = getClientIP(request.headers)
    const ipLimit = rateLimit({
      key: `onboard_free:${ip}`,
      maxAttempts: 3,
      windowMs: 60 * 60 * 1000,
    })
    if (!ipLimit.success) return rateLimitResponse(ipLimit.retryAfterMs)

    const body = await request.json()
    const {
      organizationName,
      organizationContact,
      ico,
      dic,
      street,
      city,
      postalCode,
      country,
      firstName,
      lastName,
      email,
      password,
      phoneNumber: rawPhone,
    } = body
    const phoneNumber = toE164(rawPhone)
    const locale = body.locale || 'sk'

    // Validate required fields
    if (!organizationName || !firstName || !lastName || !email || !password) {
      return NextResponse.json({ error: 'REQUIRED_FIELDS_MISSING' }, { status: 400 })
    }

    const countryCode = normalizeCountryCode(country)
    if (!countryCode) {
      return NextResponse.json({ error: 'INVALID_COUNTRY' }, { status: 400 })
    }

    if (password.length < 8) {
      return NextResponse.json({ error: 'PASSWORD_TOO_SHORT' }, { status: 400 })
    }

    // Check if email already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    })

    if (existingUser) {
      return NextResponse.json({ error: 'EMAIL_ALREADY_EXISTS' }, { status: 400 })
    }

    const verification = await signupVerification(email, rawPhone, phoneNumber)
    if (!verification.ok) {
      return NextResponse.json({ error: verification.error }, { status: 403 })
    }

    // Find the FREE tier
    const freeTier = await prisma.tier.findUnique({
      where: { name: 'FREE' },
    })

    if (!freeTier) {
      return NextResponse.json({ error: 'FREE tier not found' }, { status: 500 })
    }

    // Create org + user in transaction
    const hashedPassword = await bcrypt.hash(password, 10)

    const result = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          name: organizationName,
          mainContact: organizationContact || null,
          ico: ico || null,
          dic: dic || null,
          street: street || null,
          city: city || null,
          postalCode: postalCode || null,
          country: countryCode,
          tierId: freeTier.id,
          parentOrganizationId: null,
          onboardedBy: email,
          notificationPeriodStart: new Date(),
          purchasedVehicles: 1,
          usersLimit: freeTier.usersLimit,
          vehiclesLimit: 1,
          notificationsLimit: freeTier.notificationsLimit,
        },
      })

      const user = await tx.user.create({
        data: {
          firstName,
          lastName,
          email,
          password: hashedPassword,
          phoneNumber: phoneNumber || null,
          role: 'CLIENT',
          active: true,
          organizationId: organization.id,
          isFleetManager: true,
          loginProvider: 'credentials',
          emailVerified: new Date(),
          phoneVerified: verification.phoneVerified ? new Date() : null,
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
        },
      })

      return { organization, user }
    })

    // Send FREE welcome email (fire-and-forget)
    const origin = process.env.NEXTAUTH_URL || 'https://www.pictusweb.sk'
    postToHono('send-free-welcome-email', {
      email: result.user.email,
      firstName: result.user.firstName,
      loginUrl: `${origin}/${locale}/auth/login`,
      locale,
    }).catch((err) => console.error('Free welcome email failed:', err))

    return NextResponse.json(
      {
        success: true,
        organization: { id: result.organization.id, name: result.organization.name },
        user: result.user,
        message: 'Account created successfully',
      },
      { status: 201 },
    )
  } catch (error) {
    console.error('Free onboarding error:', error)
    return NextResponse.json(
      {
        error: 'Failed to create account',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    )
  }
}
