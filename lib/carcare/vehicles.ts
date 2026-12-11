import { Prisma, Powertrain } from '@prisma/client'
import { assertVehicleCapacity } from './limits'
import { sanitizeVehicleExtras, type VehicleExtras } from './vehicleFields'

export interface VehicleInput extends VehicleExtras {
  registerChecked?: boolean
  registration: string
  type?: string
  nickname?: string | null
  make?: string | null
  model?: string | null
  powertrain?: Powertrain | null
  country?: string | null
  vin?: string | null
  year?: number | null
  image?: string | null
  note?: string | null
}

// Create a vehicle, from catalogue selection or manual entry. `type` stays required
// (legacy column); default it from make/model when the caller only sends structured fields.
export async function createVehicle(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  input: VehicleInput,
) {
  await assertVehicleCapacity(tx, organizationId)
  const type = input.type ?? ([input.make, input.model].filter(Boolean).join(' ') || 'Vehicle')
  return tx.myVehicle.create({
    data: {
      organizationId,
      userId,
      type,
      registration: input.registration,
      nickname: input.nickname ?? null,
      make: input.make ?? null,
      model: input.model ?? null,
      powertrain: input.powertrain ?? null,
      country: input.country ?? null,
      vin: input.vin ?? null,
      year: input.year ?? null,
      image: input.image ?? null,
      note: input.note ?? null,
      ...sanitizeVehicleExtras(input),
      registerCheckedAt: input.registerChecked === true ? new Date() : null,
    },
  })
}

// Searchable make/model catalogue. Accent- and case-insensitive via Postgres
// unaccent so "skoda" matches "Škoda" (extension enabled in CARCARE_PROD_DB_CHANGES).
export interface CatalogueResult {
  id: string
  make: string
  model: string
  powertrain: Powertrain | null
  yearFrom: number | null
}

export async function searchCatalogue(
  tx: Prisma.TransactionClient,
  query: string,
  limit = 20,
): Promise<CatalogueResult[]> {
  const q = query.trim()
  if (!q) return []
  const like = `%${q}%`
  return tx.$queryRaw<CatalogueResult[]>(Prisma.sql`
    SELECT id, make, model, powertrain, year_from AS "yearFrom"
    FROM vehicle_catalogue
    WHERE unaccent(make) ILIKE unaccent(${like}) OR unaccent(model) ILIKE unaccent(${like})
    ORDER BY make ASC, model ASC
    LIMIT ${limit}
  `)
}

// Powertrain- and country-applicable event templates for a vehicle. A template with an
// empty powertrains list applies to all; a null country applies to all countries.
export async function suggestTemplatesForVehicle(
  tx: Prisma.TransactionClient,
  vehicle: { powertrain?: Powertrain | null; country?: string | null },
) {
  const countryOr = vehicle.country
    ? [{ country: null }, { country: vehicle.country }]
    : [{ country: null }]
  const templates = await tx.eventTemplate.findMany({
    where: { active: true, OR: countryOr },
  })
  return templates.filter(
    (t) =>
      t.powertrains.length === 0 ||
      (vehicle.powertrain != null && t.powertrains.includes(vehicle.powertrain)),
  )
}

// The vehicle's current odometer: the newest of its recorded readings and the mileage
// entered when completing an event, so a service logged "at 85 000 km" shows up on the
// vehicle without typing the same number twice.
export async function latestVehicleMileage(
  tx: Prisma.TransactionClient,
  vehicleId: string,
): Promise<{ kilometers: number; date: Date } | null> {
  const [reading, completion] = await Promise.all([
    tx.myVehicleMileage.findFirst({
      where: { vehicleId, deletedAt: null },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      select: { kilometers: true, date: true },
    }),
    tx.eventOccurrence.findFirst({
      where: {
        vehicleId,
        status: 'COMPLETED',
        completedMileage: { not: null },
        completedAt: { not: null },
      },
      orderBy: { completedAt: 'desc' },
      select: { completedMileage: true, completedAt: true },
    }),
  ])
  const fromCompletion =
    completion?.completedMileage != null && completion.completedAt
      ? { kilometers: completion.completedMileage, date: completion.completedAt }
      : null
  if (reading && fromCompletion)
    return fromCompletion.date.getTime() > reading.date.getTime() ? fromCompletion : reading
  return reading ?? fromCompletion
}
