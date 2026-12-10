import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { sameOriginOk } from '@/lib/sameOrigin'
import { resolveCarCareSession } from '@/lib/carcare/apiAuth'
import { canModifyVehicle } from '@/lib/carcare/garage'

const MAX_KILOMETERS = 9_999_999

// POST /api/carcare/vehicles/[id]/mileage — record the vehicle's current odometer reading.
// Body: { kilometers: number }
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOriginOk(request)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  const { id } = await params
  const session = await resolveCarCareSession()
  if (!session?.organizationId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => ({}))) as { kilometers?: unknown }
  const kilometers = typeof body.kilometers === 'number' ? Math.round(body.kilometers) : NaN
  if (!(kilometers >= 0 && kilometers <= MAX_KILOMETERS))
    return NextResponse.json({ error: 'invalid-kilometers' }, { status: 400 })

  const result = await prisma.$transaction(async (tx) => {
    const vehicle = await tx.myVehicle.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, organizationId: true },
    })
    if (!vehicle) return 'not-found'
    if (!(await canModifyVehicle(tx, session.userId, id))) return 'forbidden'

    await tx.myVehicleMileage.create({
      data: {
        vehicleId: id,
        organizationId: vehicle.organizationId,
        userId: session.userId,
        kilometers,
        date: new Date(),
      },
    })
    return 'ok'
  })

  if (result === 'not-found') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (result === 'forbidden') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ ok: true })
}
