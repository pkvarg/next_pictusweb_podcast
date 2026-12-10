import { NextRequest, NextResponse } from 'next/server'
import db from '@/db/db'
import { isAdminSession } from '@/lib/adminGuard'

export async function GET(request: NextRequest) {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const contactLogs = await db.contactLog.findMany({
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json(contactLogs)
  } catch (error) {
    console.error('Error fetching contact logs:', error)
    return NextResponse.json({ error: 'Failed to fetch contact logs' }, { status: 500 })
  }
}
