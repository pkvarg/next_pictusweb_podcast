import { NextRequest, NextResponse } from 'next/server'
import { isAdminSession } from '@/lib/adminGuard'

// Download proxy for the admin audio page (works around CORS on the file host). Admin only:
// it fetches a caller-supplied URL from the server, so it must not be an open proxy. The
// response is always a binary attachment, never a page rendered on this origin.
export async function GET(req: NextRequest) {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { searchParams } = new URL(req.url)
    const fileUrl = searchParams.get('url')
    const filename = (searchParams.get('filename') || 'download').replace(/[^\w.\- ]/g, '_')

    if (!fileUrl) {
      return NextResponse.json({ error: 'URL parameter is required' }, { status: 400 })
    }

    let target: URL
    try {
      target = new URL(fileUrl)
    } catch {
      return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
    }
    const insecureAllowed = process.env.NODE_ENV !== 'production' && target.protocol === 'http:'
    if (target.protocol !== 'https:' && !insecureAllowed) {
      return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
    }

    const response = await fetch(target)

    if (!response.ok) {
      return NextResponse.json({ error: 'Failed to fetch file' }, { status: response.status })
    }

    const buffer = Buffer.from(await response.arrayBuffer())

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': buffer.length.toString(),
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('Download error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
