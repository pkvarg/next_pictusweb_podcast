import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import prisma from '@/db/db'
import { postToHono } from '@/lib/honoClient'
import { sameOriginOk } from '@/lib/sameOrigin'

/**
 * Sends the logged-in client a "your reminder was created" confirmation email,
 * but ONLY if their organization opted in (confirmNotificationCreation). No-op
 * otherwise. Called after a notification/batch is created.
 */
export async function POST(request: NextRequest) {
  if (!sameOriginOk(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  }
  try {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
    })
    if (!token?.id && !token?.email) {
      return NextResponse.json({ sent: false }, { status: 200 })
    }

    const organizationId = token.organizationId as string | undefined
    if (!organizationId) return NextResponse.json({ sent: false }, { status: 200 })

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { confirmNotificationCreation: true },
    })
    if (!org?.confirmNotificationCreation) {
      return NextResponse.json({ sent: false }, { status: 200 })
    }

    const user = await prisma.user.findFirst({
      where: {
        ...(token.id ? { id: token.id as string } : { email: token.email as string }),
        deletedAt: null,
        active: true,
      },
      select: { email: true, firstName: true },
    })
    if (!user?.email) return NextResponse.json({ sent: false }, { status: 200 })

    const body = await request.json().catch(() => ({}))
    const locale = typeof body?.locale === 'string' ? body.locale : 'sk'

    await postToHono('send-notification-created-email', {
      email: user.email,
      firstName: user.firstName || '',
      locale,
    }).catch(() => {})

    return NextResponse.json({ sent: true })
  } catch (error) {
    console.error('confirm-notification-created error:', error)
    return NextResponse.json({ sent: false }, { status: 200 })
  }
}
