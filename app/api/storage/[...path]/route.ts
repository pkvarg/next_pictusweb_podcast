import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'

const STORAGE_ROOT = path.join(process.cwd(), 'public/storage')

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const resolvedParams = await params
  // Segments arrive URL-decoded, so "..%2F..%2F.env" becomes "../../.env". Resolve first and
  // serve only what stays inside the storage folder.
  const filePath = path.resolve(STORAGE_ROOT, ...resolvedParams.path)
  if (!filePath.startsWith(STORAGE_ROOT + path.sep)) {
    return new NextResponse('File Not Found', { status: 404 })
  }

  try {
    const file = fs.readFileSync(filePath)
    return new NextResponse(file, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return new NextResponse('File Not Found', { status: 404 })
  }
}
