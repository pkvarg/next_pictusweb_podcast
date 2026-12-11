export const VEHICLE_TEXT_FIELDS = {
  color: 60,
  bodyType: 80,
  vehicleKind: 160,
  category: 10,
  gearbox: 40,
  tyreSize: 40,
} as const

export const VEHICLE_NUMBER_FIELDS = {
  firstRegistrationYear: { min: 1900, max: 2100 },
  engineCcm: { min: 1, max: 100000 },
  powerKw: { min: 1, max: 10000 },
  seats: { min: 1, max: 200 },
  doors: { min: 1, max: 10 },
  maxWeightKg: { min: 1, max: 200000 },
} as const

export type VehicleTextField = keyof typeof VEHICLE_TEXT_FIELDS
export type VehicleNumberField = keyof typeof VEHICLE_NUMBER_FIELDS
export type VehicleExtraField = VehicleTextField | VehicleNumberField

export type VehicleExtras = { [K in VehicleTextField]?: string | null } & {
  [K in VehicleNumberField]?: number | null
}

export const VEHICLE_TEXT_FIELD_KEYS = Object.keys(VEHICLE_TEXT_FIELDS) as VehicleTextField[]
export const VEHICLE_NUMBER_FIELD_KEYS = Object.keys(VEHICLE_NUMBER_FIELDS) as VehicleNumberField[]
export const VEHICLE_EXTRA_FIELD_KEYS: VehicleExtraField[] = [
  ...VEHICLE_TEXT_FIELD_KEYS,
  ...VEHICLE_NUMBER_FIELD_KEYS,
]

export function sanitizeVehicleExtras(source: object): VehicleExtras {
  const input = source as Record<string, unknown>
  const data: VehicleExtras = {}
  for (const key of VEHICLE_TEXT_FIELD_KEYS) {
    if (!(key in input)) continue
    const value = input[key]
    data[key] =
      typeof value === 'string' && value.trim()
        ? value.trim().slice(0, VEHICLE_TEXT_FIELDS[key])
        : null
  }
  for (const key of VEHICLE_NUMBER_FIELD_KEYS) {
    if (!(key in input)) continue
    const value = typeof input[key] === 'number' ? Math.round(input[key] as number) : NaN
    const { min, max } = VEHICLE_NUMBER_FIELDS[key]
    data[key] = Number.isFinite(value) && value >= min && value <= max ? value : null
  }
  return data
}

export const VEHICLE_EXTRA_FIELD_ORDER: VehicleExtraField[] = [
  'color',
  'bodyType',
  'vehicleKind',
  'category',
  'gearbox',
  'engineCcm',
  'powerKw',
  'seats',
  'doors',
  'maxWeightKg',
  'firstRegistrationYear',
  'tyreSize',
]

export const VEHICLE_FIELD_UNITS: Partial<Record<VehicleExtraField, string>> = {
  engineCcm: 'cm³',
  powerKw: 'kW',
  maxWeightKg: 'kg',
}

export function isVehicleNumberField(key: VehicleExtraField): key is VehicleNumberField {
  return key in VEHICLE_NUMBER_FIELDS
}
