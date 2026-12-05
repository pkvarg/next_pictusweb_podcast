import { NextRequest, NextResponse } from 'next/server'
import { checkIPBan } from '@/lib/checkIPBan'
import db from '@/db/db'
import axios from 'axios'
import { rateLimit, rateLimitResponse, getClientIP } from '@/lib/rateLimit'
import { honoSecretHeaders } from '@/lib/honoClient'

/**
 * Contact form proxy with IP ban protection
 * Checks if IP is banned before forwarding to Hono API
 * Logs all successful (non-bot) submissions to ContactLog for spam analysis
 */
export async function POST(request: NextRequest) {
  try {
    // Rate limit: 3 per IP per hour
    const ip = getClientIP(request.headers)
    const ipLimit = rateLimit({ key: `contact:${ip}`, maxAttempts: 3, windowMs: 60 * 60 * 1000 })
    if (!ipLimit.success) return rateLimitResponse(ipLimit.retryAfterMs)

    // Check if IP is banned first
    const ipCheck = await checkIPBan(request)
    if (ipCheck.isBanned && ipCheck.banInfo) {
      return NextResponse.json(
        {
          error: 'Access Denied',
          message: ipCheck.banInfo.message,
          code: 'IP_BANNED',
        },
        { status: 403 },
      )
    }

    // Get request body
    const body = await request.json()

    // Capture request metadata for logging
    const userAgent = request.headers.get('user-agent') || 'Unknown'
    const ipAddress =
      request.headers.get('x-forwarded-for')?.split(',')[0] ||
      request.headers.get('x-real-ip') ||
      'Unknown'
    const referer = request.headers.get('referer') || null
    const acceptLanguage = request.headers.get('accept-language') || null

    // Forward to Hono API
    const honoApiUrl = `${process.env.NEXT_PUBLIC_HONO_API_URL}/api/contact`

    const response = await axios.post(honoApiUrl, body, {
      headers: {
        'Content-Type': 'application/json',
        ...honoSecretHeaders(),
      },
    })

    // Log successful submission to ContactLog (non-blocking)
    db.contactLog
      .create({
        data: {
          name: body.name || null,
          email: body.email || null,
          phone: body.phone || null,
          message: body.mailMessage || null,
          subject: body.subject || null,
          locale: body.locale || null,
          origin: body.origin || null,
          ipAddress,
          userAgent,
          referer,
          acceptLanguage,
          timeSpent: body.timeSpent || null,
          emailSent: true,
        },
      })
      .catch((err) => console.error('Failed to log contact submission:', err))

    // Return Hono API response
    return NextResponse.json(response.data, { status: response.status })
  } catch (error) {
    console.error('Contact form proxy error:', error)

    // Handle axios errors
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(
        {
          error: error.response.data?.error || 'Failed to send message',
          message: error.response.data?.message || 'An error occurred',
        },
        { status: error.response.status },
      )
    }

    // Handle other errors
    return NextResponse.json(
      {
        error: 'Internal server error',
        message: 'Failed to process contact form submission',
      },
      { status: 500 },
    )
  }
}
