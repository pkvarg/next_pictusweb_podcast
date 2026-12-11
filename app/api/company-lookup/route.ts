import { NextRequest, NextResponse } from 'next/server'
import { findDic, normalizeIco, searchCompanies } from '@/lib/companyLookup'
import { getClientIP, rateLimit, rateLimitResponse } from '@/lib/rateLimit'

const MAX_QUERY_LENGTH = 100

export async function GET(request: NextRequest) {
  const limit = rateLimit({
    key: `company_lookup:${getClientIP(request.headers)}`,
    maxAttempts: 40,
    windowMs: 5 * 60 * 1000,
  })
  if (!limit.success) return rateLimitResponse(limit.retryAfterMs)

  const params = request.nextUrl.searchParams
  const icoParam = params.get('ico')
  if (icoParam !== null) {
    const ico = normalizeIco(icoParam)
    if (!ico) return NextResponse.json({ error: 'invalid_ico' }, { status: 400 })
    return NextResponse.json({ dic: await findDic(ico) })
  }

  const query = (params.get('q') ?? '').trim()
  if (!query || query.length > MAX_QUERY_LENGTH) {
    return NextResponse.json({ error: 'invalid_query' }, { status: 400 })
  }

  const result = await searchCompanies(query)
  if (result.status === 'unavailable') {
    return NextResponse.json({ error: 'register_unavailable' }, { status: 503 })
  }
  return NextResponse.json({ companies: result.companies })
}
