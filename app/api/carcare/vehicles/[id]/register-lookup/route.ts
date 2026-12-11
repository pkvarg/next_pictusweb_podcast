import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { sameOriginOk } from '@/lib/sameOrigin'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { canModifyVehicle } from '@/lib/carcare/garage'
import { rateLimit, rateLimitResponse } from '@/lib/rateLimit'
import {
  REGISTER_LOOKUP_COUNTRIES,
  emptyFieldUpdates,
  lookupPlate,
  resolveLookupCountry,
} from '@/lib/carcare/vehicleRegister'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginOk(request)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  const { id } = await params
  const session = await resolveCarCareSession()
  if (!session?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const vehicle = await prisma.$transaction(async (tx) => {
    const found = await tx.myVehicle.findFirst({
      where: { id, deletedAt: null },
      include: { organizationRelation: { select: { country: true } } },
    })
    if (!found) return 'not-found'
    if (!(await canModifyVehicle(tx, session.userId, id))) return 'forbidden'
    return found
  })
  if (vehicle === 'not-found') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (vehicle === 'forbidden') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const limit = rateLimit({
    key: `vehicle_lookup:${session.userId}`,
    maxAttempts: 10,
    windowMs: 10 * 60 * 1000,
  })
  if (!limit.success) return rateLimitResponse(limit.retryAfterMs)

  const country = resolveLookupCountry(vehicle.country, vehicle.organizationRelation.country)
  if (!REGISTER_LOOKUP_COUNTRIES.includes(country)) {
    return NextResponse.json({ status: 'unsupported_country' })
  }

  const result = await lookupPlate(country, vehicle.registration)
  if (result.status === 'not_found') {
    await prisma.myVehicle.update({ where: { id }, data: { registerCheckedAt: new Date() } })
  }
  if (result.status !== 'ok') return NextResponse.json({ status: result.status })

  const body = (await request.json().catch(() => ({}))) as { vin?: unknown }
  const wantedVin = typeof body.vin === 'string' ? body.vin.trim().toUpperCase() : null
  const chosen = wantedVin
    ? result.vehicles.find((candidate) => candidate.vin?.toUpperCase() === wantedVin)
    : result.vehicles.length === 1
      ? result.vehicles[0]
      : undefined
  if (!chosen) return NextResponse.json({ status: 'choose', candidates: result.vehicles })

  const updates = emptyFieldUpdates(vehicle, chosen)
  await prisma.myVehicle.update({
    where: { id },
    data: { ...updates, registerCheckedAt: new Date() },
  })
  return NextResponse.json({ status: 'filled', filled: Object.keys(updates) })
}
