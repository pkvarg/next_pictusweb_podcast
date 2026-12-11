import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { isAdminSession } from '@/lib/adminGuard'
import { sameOriginOk } from '@/lib/sameOrigin'
import {
  REGISTER_LOOKUP_COUNTRIES,
  emptyFieldUpdates,
  lookupPlate,
  normalizePlate,
  resolveLookupCountry,
} from '@/lib/carcare/vehicleRegister'

const MAX_PER_RUN = 8

type Outcome = 'filled' | 'nothing_new' | 'not_found' | 'several_matches' | 'skipped'

const pending = { deletedAt: null, registerCheckedAt: null } as const

export async function GET() {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return NextResponse.json({ remaining: await prisma.myVehicle.count({ where: pending }) })
}

export async function POST(request: NextRequest) {
  if (!sameOriginOk(request)) return NextResponse.json({ error: 'Invalid origin' }, { status: 403 })
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const vehicles = await prisma.myVehicle.findMany({
    where: pending,
    orderBy: { createdAt: 'asc' },
    take: MAX_PER_RUN,
    include: { organizationRelation: { select: { country: true } } },
  })

  const results: { id: string; registration: string; outcome: Outcome }[] = []
  let stopped: 'quota' | 'unavailable' | 'not_configured' | null = null

  for (const vehicle of vehicles) {
    const country = resolveLookupCountry(vehicle.country, vehicle.organizationRelation.country)
    const supported = REGISTER_LOOKUP_COUNTRIES.includes(country)
    const lookup =
      supported && normalizePlate(vehicle.registration)
        ? await lookupPlate(country, vehicle.registration)
        : null

    if (lookup && lookup.status !== 'ok' && lookup.status !== 'not_found') {
      stopped = lookup.status
      break
    }

    const chosen =
      lookup?.status === 'ok' && lookup.vehicles.length === 1 ? lookup.vehicles[0] : null
    const updates = chosen ? emptyFieldUpdates(vehicle, chosen) : {}
    await prisma.myVehicle.update({
      where: { id: vehicle.id },
      data: { ...updates, registerCheckedAt: new Date() },
    })

    let outcome: Outcome = 'skipped'
    if (chosen) outcome = Object.keys(updates).length ? 'filled' : 'nothing_new'
    else if (lookup?.status === 'ok') outcome = 'several_matches'
    else if (lookup?.status === 'not_found') outcome = 'not_found'
    results.push({ id: vehicle.id, registration: vehicle.registration, outcome })
  }

  return NextResponse.json({
    results,
    stopped,
    remaining: await prisma.myVehicle.count({ where: pending }),
  })
}
