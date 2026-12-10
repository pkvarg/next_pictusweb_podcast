import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { sameOriginOk } from '@/lib/sameOrigin'
import { getClientIP } from '@/lib/rateLimit'
import { DEVICE_TRUST_COOKIE, TRUST_DAYS, trustDevice } from '@/lib/loginOtp'

const FRESH_CODE_WINDOW_MS = 10 * 60 * 1000

// Remembers this browser for the signed-in user, so the next password login skips the
// emailed code. Only right after a login that was confirmed with a code: a session opened
// any other way (trusted device, impersonation, an old cookie) cannot mint device trust.
export async function POST(request: NextRequest) {
  if (!sameOriginOk(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  }

  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET })
  if (!token?.id || token.invalid || token.impersonatedBy) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const otpAt = typeof token.otpAt === 'number' ? token.otpAt : 0
  if (Date.now() - otpAt > FRESH_CODE_WINDOW_MS) {
    return NextResponse.json({ error: 'Code confirmation required' }, { status: 403 })
  }

  try {
    const deviceToken = await trustDevice(token.id as string, {
      userAgent: request.headers.get('user-agent'),
      ipAddress: getClientIP(request.headers),
    })

    const response = NextResponse.json({ success: true })
    response.cookies.set(DEVICE_TRUST_COOKIE, deviceToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: TRUST_DAYS * 24 * 60 * 60,
      path: '/',
    })
    return response
  } catch (error) {
    console.error('Trust device error:', error)
    return NextResponse.json({ error: 'Failed to set device trust' }, { status: 500 })
  }
}
