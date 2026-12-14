// Shared CarCare date/time formatting. All dates are shown in the reminder timezone
// (Europe/Bratislava), matching when notifications are actually sent, in a fixed
// DD/MM/YYYY (and DD/MM/YYYY HH:MM) format regardless of the viewer's locale/region.

const TZ = 'Europe/Bratislava'

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value == null) return null
  const d = value instanceof Date ? value : new Date(value)
  return isNaN(d.getTime()) ? null : d
}

function parts(d: Date, withTime: boolean) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {}),
  })
  const map: Record<string, string> = {}
  for (const p of fmt.formatToParts(d)) map[p.type] = p.value
  return map
}

// DD/MM/YYYY in Europe/Bratislava.
export function formatDate(value: string | number | Date | null | undefined): string {
  const d = toDate(value)
  if (!d) return '—'
  const p = parts(d, false)
  return `${p.day}/${p.month}/${p.year}`
}

// DD/MM/YYYY HH:MM in Europe/Bratislava.
export function formatDateTime(value: string | number | Date | null | undefined): string {
  const d = toDate(value)
  if (!d) return '—'
  const p = parts(d, true)
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

// YYYY-MM-DD in Europe/Bratislava, for values passed on to the reminder texts.
export function localDateISO(value: string | number | Date): string {
  const p = parts(new Date(value), false)
  return `${p.year}-${p.month}-${p.day}`
}

// HH:MM in Europe/Bratislava.
export function localTime(value: string | number | Date): string {
  const p = parts(new Date(value), true)
  return `${p.hour}:${p.minute}`
}

// Whole calendar days from one moment to another, counted in Europe/Bratislava dates, so a
// reminder sent at noon for a due date the next morning still says "tomorrow".
export function localDaysBetween(from: string | number | Date, to: string | number | Date): number {
  const day = (v: string | number | Date) => Date.parse(`${localDateISO(v)}T00:00:00Z`)
  return Math.round((day(to) - day(from)) / 86_400_000)
}
