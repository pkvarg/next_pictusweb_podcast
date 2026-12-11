import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { rateLimit, rateLimitResponse } from '@/lib/rateLimit'
import {
  REGISTER_LOOKUP_COUNTRIES,
  lookupPlate,
  normalizePlate,
  resolveLookupCountry,
} from '@/lib/carcare/vehicleRegister'

export async function GET(request: NextRequest) {
  const session = await resolveCarCareSession()
  if (!session?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!session.canModify) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const limit = rateLimit({
    key: `vehicle_lookup:${session.userId}`,
    maxAttempts: 10,
    windowMs: 10 * 60 * 1000,
  })
  if (!limit.success) return rateLimitResponse(limit.retryAfterMs)

  const params = request.nextUrl.searchParams
  const plate = normalizePlate(params.get('plate'))
  if (!plate) return NextResponse.json({ error: 'invalid_plate' }, { status: 400 })

  const organization = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { country: true },
  })
  const country = resolveLookupCountry(params.get('country'), organization?.country)
  if (!REGISTER_LOOKUP_COUNTRIES.includes(country)) {
    return NextResponse.json({ status: 'unsupported_country' })
  }

  const result = await lookupPlate(country, plate)
  return NextResponse.json(result)
}
