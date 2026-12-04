import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import jwt from 'jsonwebtoken'

const METABASE_SITE_URL = process.env.METABASE_SITE_URL
const METABASE_SECRET_KEY = process.env.METABASE_SECRET_KEY

// Dashboards the admin page may embed, keyed by the ?dashboard= query value.
// Only these ids can be signed, so the route never embeds an arbitrary dashboard.
const DASHBOARDS: Record<string, number> = {
  notifications: parseInt(process.env.METABASE_DASHBOARD_ID || '10'),
  'pocketbase-logins': parseInt(process.env.METABASE_LOGINS_DASHBOARD_ID || '12'),
}

// Middleware skips /api, so the admin check has to live here: a signed embed URL opens the dashboard for anyone.
export async function GET(request: NextRequest) {
  try {
    const session = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
    })
    if (!session) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }
    if (session.role !== 'ADMIN' && session.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    if (!METABASE_SITE_URL || !METABASE_SECRET_KEY) {
      console.error('Metabase environment variables not configured')
      return NextResponse.json({ error: 'Metabase not configured' }, { status: 500 })
    }

    const key = request.nextUrl.searchParams.get('dashboard') ?? 'notifications'
    const dashboardId = DASHBOARDS[key]
    if (!dashboardId) {
      return NextResponse.json({ error: 'Unknown dashboard' }, { status: 404 })
    }

    const payload = {
      resource: { dashboard: dashboardId },
      params: {},
      exp: Math.round(Date.now() / 1000) + (10 * 60) // 10 minute expiration
    }

    const token = jwt.sign(payload, METABASE_SECRET_KEY)

    const iframeUrl = `${METABASE_SITE_URL}/embed/dashboard/${token}#bordered=true&titled=true`

    return NextResponse.json({ iframeUrl })
  } catch (error) {
    console.error('Error generating Metabase embed URL:', error)
    return NextResponse.json({ error: 'Failed to generate embed URL' }, { status: 500 })
  }
}
