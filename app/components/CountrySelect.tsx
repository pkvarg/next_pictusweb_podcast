'use client'

import { useLocale } from 'next-intl'
import { COUNTRY_CODES } from '@/lib/country'

interface CountrySelectProps {
  value: string
  onChange: (code: string) => void
  className: string
  allowEmpty?: boolean
}

export default function CountrySelect({
  value,
  onChange,
  className,
  allowEmpty = false,
}: CountrySelectProps) {
  const locale = useLocale()
  const names = new Intl.DisplayNames([locale], { type: 'region' })
  const options = COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort(
    (a, b) => a.name.localeCompare(b.name, locale),
  )

  return (
    <select
      name="country-name"
      autoComplete="country-name"
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {allowEmpty && (
        <option value="" className="bg-pictus-black">
          —
        </option>
      )}
      {options.map((option) => (
        <option key={option.code} value={option.code} className="bg-pictus-black">
          {option.name}
        </option>
      ))}
    </select>
  )
}
