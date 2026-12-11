import { Powertrain } from '@prisma/client'
import { normalizeCountryCode } from '@/lib/country'
import { sanitizeVehicleExtras, type VehicleExtras } from './vehicleFields'

export interface RegisterVehicle extends VehicleExtras {
  vin: string | null
  make: string | null
  model: string | null
  year: number | null
  powertrain: Powertrain | null
}

export type RegisterLookup =
  | { status: 'ok'; vehicles: RegisterVehicle[] }
  | { status: 'not_found' }
  | { status: 'quota' }
  | { status: 'unavailable' }
  | { status: 'not_configured' }

interface RegisterBasic {
  vin?: string | null
  brand?: string | null
  model?: string | null
  year_of_production?: number | null
  vehicle_category?: string | null
  vehicle_type?: string | null
  body_type?: string | null
  fuel?: string | null
  color?: string | null
  volume_ccm?: number | null
  power_kw?: number | null
  weight_max?: number | null
  seats?: number | null
  doors?: number | null
  gearbox?: string | null
  first_registration_year?: number | null
}

export const REGISTER_LOOKUP_COUNTRIES = ['SK']

const API_URL = 'https://overenie.digital/api/v1'
const TIMEOUT_MS = 10000
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const CACHE_MAX_ENTRIES = 500

type LookupCache = Map<string, { expires: number; value: RegisterLookup }>
const shared = globalThis as { vehicleRegisterCache?: LookupCache }
const cache: LookupCache = (shared.vehicleRegisterCache ??= new Map())

export function resetVehicleRegisterCache() {
  cache.clear()
}

export function normalizePlate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const plate = value.replace(/[\s-]+/g, '').toUpperCase()
  return /^[A-Z0-9]{2,16}$/.test(plate) ? plate : null
}

export function resolveLookupCountry(
  vehicleCountry: string | null | undefined,
  organizationCountry: string | null | undefined,
): string {
  return normalizeCountryCode(vehicleCountry) ?? normalizeCountryCode(organizationCountry) ?? 'SK'
}

const FUEL_KEYWORDS: [RegExp, Powertrain][] = [
  [/plug|phev/, Powertrain.PHEV],
  [/mild|mhev/, Powertrain.MHEV],
  [/hybrid|hev/, Powertrain.HEV],
  [/hydrogen|vod[ií]k/, Powertrain.HYDROGEN],
  [/lpg/, Powertrain.LPG],
  [/cng|natural/, Powertrain.CNG],
  [/electric|elektr|bev/, Powertrain.BEV],
  [/diesel|nafta/, Powertrain.DIESEL],
  [/petrol|gasoline|benz/, Powertrain.PETROL],
]

export function powertrainFromFuel(fuel: string | null | undefined): Powertrain | null {
  const value = (fuel ?? '').toLowerCase()
  if (!value) return null
  return FUEL_KEYWORDS.find(([pattern]) => pattern.test(value))?.[1] ?? null
}

const text = (value: string | null | undefined, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null

function productionYear(basic: RegisterBasic): number | null {
  const years = [basic.year_of_production, basic.first_registration_year].filter(
    (year): year is number => typeof year === 'number' && year >= 1900 && year <= 2100,
  )
  return years.length ? Math.min(...years) : null
}

export function toRegisterVehicle(basic: RegisterBasic): RegisterVehicle {
  return {
    vin: text(basic.vin, 20),
    make: text(basic.brand, 60),
    model: text(basic.model, 60),
    year: productionYear(basic),
    powertrain: powertrainFromFuel(basic.fuel),
    ...sanitizeVehicleExtras({
      firstRegistrationYear: basic.first_registration_year,
      color: basic.color,
      bodyType: basic.body_type,
      vehicleKind: basic.vehicle_type,
      category: basic.vehicle_category,
      gearbox: basic.gearbox,
      engineCcm: basic.volume_ccm,
      powerKw: basic.power_kw,
      seats: basic.seats,
      doors: basic.doors,
      maxWeightKg: basic.weight_max,
    }),
  }
}

export function emptyFieldUpdates(
  vehicle: Partial<Record<keyof RegisterVehicle, unknown>>,
  register: RegisterVehicle,
): Partial<RegisterVehicle> {
  const updates: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(register)) {
    const existing = vehicle[key as keyof RegisterVehicle]
    if (value != null && (existing == null || existing === '')) updates[key] = value
  }
  return updates as Partial<RegisterVehicle>
}

function remember(key: string, value: RegisterLookup): RegisterLookup {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { expires: Date.now() + CACHE_TTL_MS, value })
  return value
}

export async function lookupPlate(country: string, plateInput: string): Promise<RegisterLookup> {
  const apiKey = process.env.OVERENIE_DIGITAL_API_KEY
  if (!apiKey) return { status: 'not_configured' }
  const plate = normalizePlate(plateInput)
  if (!plate || !REGISTER_LOOKUP_COUNTRIES.includes(country)) return { status: 'not_found' }

  const key = `${country}:${plate}`
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value

  try {
    const response = await fetch(`${API_URL}/vehicles/license-plates/${country}/${plate}`, {
      headers: { Accept: 'application/json', 'X-API-Key': apiKey },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status === 404) return remember(key, { status: 'not_found' })
    if (response.status === 429) {
      const exhausted = response.headers.get('x-quota-remaining') === '0'
      console.error(`[vehicle-register] limited, monthly quota exhausted: ${exhausted}`)
      return { status: exhausted ? 'quota' : 'unavailable' }
    }
    if (response.status === 401 || response.status === 403) {
      console.error(`[vehicle-register] key rejected with ${response.status}`)
      return { status: 'not_configured' }
    }
    if (!response.ok) {
      console.error(`[vehicle-register] register answered ${response.status}`)
      return { status: 'unavailable' }
    }

    const body = (await response.json()) as { data?: { basic?: RegisterBasic }[] }
    const seen = new Set<string>()
    const vehicles = (body.data ?? [])
      .map((entry) => toRegisterVehicle(entry.basic ?? {}))
      .filter((vehicle) => {
        const identity = vehicle.vin ?? `${vehicle.make}|${vehicle.model}|${vehicle.year}`
        if (seen.has(identity)) return false
        seen.add(identity)
        return true
      })
    return remember(key, vehicles.length ? { status: 'ok', vehicles } : { status: 'not_found' })
  } catch (error) {
    console.error('[vehicle-register] request failed', error)
    return { status: 'unavailable' }
  }
}
