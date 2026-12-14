import type { Prisma } from '@prisma/client'
import { sendPush } from './push'
import { toE164 } from '@/lib/phone'
import { postToHono } from '@/lib/honoClient'
import { reminderAction } from './eventFlow'
import { localDateISO, localDaysBetween, localTime } from './datetime'

export type DeliveryContext = Prisma.NotificationDeliveryGetPayload<{
  include: {
    recipient: true
    occurrence: {
      include: {
        recurringEvent: {
          include: {
            organization: {
              select: { notificationLocale: true; notificationsBlocked: true; deletedAt: true }
            }
          }
        }
        vehicle: { select: { registration: true; nickname: true; make: true; model: true } }
        appointments: {
          where: { status: 'BOOKED' }
          orderBy: { scheduledAt: 'desc' }
          take: 1
          select: { scheduledAt: true; provider: { select: { name: true } } }
        }
      }
    }
  }
}>

export type SendFn = (d: DeliveryContext) => Promise<void>
export type Channels = Record<'EMAIL' | 'SMS' | 'PUSH' | 'IN_APP', SendFn>

const HONO = process.env.NEXT_PUBLIC_HONO_API_URL

const orgLocale = (d: DeliveryContext) =>
  d.occurrence.recurringEvent.organization.notificationLocale

const APP_BASE = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || '').replace(
  /\/$/,
  '',
)

// The reminder opens the event it is about, not the fleet home page.
const appLink = (d: DeliveryContext) =>
  `${APP_BASE}/${orgLocale(d)}/client/my-fleet/events/${d.occurrence.recurringEventId}`

// What the reminder says besides the event name: which vehicle, when it is due, how many
// days are left and, when a visit is booked, when and where. Dates go out as plain
// Europe/Bratislava values; the wording per language lives in the hono_bun template.
export function reminderDetails(d: DeliveryContext, now: Date = new Date()) {
  const { recurringEvent, vehicle, dueDate } = d.occurrence
  const visit = d.occurrence.appointments[0]
  const vehicleName =
    vehicle.nickname?.trim() || [vehicle.make, vehicle.model].filter(Boolean).join(' ').trim()
  return {
    action: reminderAction(recurringEvent),
    vehicle: vehicleName || undefined,
    plate: vehicle.registration || undefined,
    dueDate: dueDate ? localDateISO(dueDate) : undefined,
    daysLeft: dueDate ? localDaysBetween(now, dueDate) : undefined,
    visit: visit
      ? {
          date: localDateISO(visit.scheduledAt),
          time: localTime(visit.scheduledAt),
          daysLeft: localDaysBetween(now, visit.scheduledAt),
          place: visit.provider?.name || undefined,
        }
      : undefined,
  }
}

const appLogo = () => (APP_BASE ? `${APP_BASE}/pictus/pictus-icon.png` : undefined)

const PUSH_BODY: Record<string, string> = {
  sk: 'Pripomienka FleetSync',
  en: 'FleetSync reminder',
  hu: 'FleetSync emlékeztető',
  de: 'FleetSync-Erinnerung',
}

// Real senders. Email and SMS go through the hono_bun service (the prepared delivery
// infrastructure) at POST /api/pictusweb/client/send-reminder. IN_APP needs no transport
// (the delivery row itself is the in-app item). PUSH arrives in M15.
export const honoChannels: Channels = {
  IN_APP: async () => {
    /* no transport — surfaced via listInAppNotifications */
  },
  EMAIL: async (d) => {
    if (!HONO) throw new Error('NEXT_PUBLIC_HONO_API_URL not set')
    const to = d.recipient.email
    if (!to) throw new Error('recipient has no email')
    const res = await postToHono('send-reminder', {
      channel: 'email',
      to,
      stage: d.stage,
      event: d.occurrence.recurringEvent.name,
      locale: orgLocale(d),
      link: appLink(d),
      ...reminderDetails(d),
      logo: appLogo(),
    })
    if (!res.ok) throw new Error(`email send failed: ${res.status}`)
  },
  SMS: async (d) => {
    if (!HONO) throw new Error('NEXT_PUBLIC_HONO_API_URL not set')
    const to = toE164(d.recipient.phoneNumber)
    if (!to) throw new Error('recipient has no phone number')
    const res = await postToHono('send-reminder', {
      channel: 'sms',
      to,
      stage: d.stage,
      event: d.occurrence.recurringEvent.name,
      locale: orgLocale(d),
      link: appLink(d),
      ...reminderDetails(d),
    })
    if (!res.ok) throw new Error(`sms send failed: ${res.status}`)
  },
  PUSH: async (d) => {
    await sendPush(d.recipient.id, {
      title: d.occurrence.recurringEvent.name,
      body: PUSH_BODY[orgLocale(d)] ?? PUSH_BODY.sk,
      url: '/client/my-fleet',
      tag: `occ-${d.occurrence.id}`,
    })
  },
}
