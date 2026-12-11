import { EU_DIAL_CODES } from '@/lib/phone'

export const COUNTRY_CODES: string[] = EU_DIAL_CODES.map((country) => country.code)

export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  return COUNTRY_CODES.includes(code) ? code : null
}
