import { describe, expect, it } from 'vitest'
import { eventHasVisit, reminderAction } from '@/lib/carcare/eventFlow'
import { reminderDetails, type DeliveryContext } from '@/lib/carcare/channels'
import { localDateISO, localDaysBetween, localTime } from '@/lib/carcare/datetime'

describe('event flow', () => {
  it('gives a visit step to garage events and events created by hand', () => {
    expect(eventHasVisit({ actionType: 'INSPECT', category: 'inspection' })).toBe(true)
    expect(eventHasVisit({ actionType: 'BOOK', category: 'tyres' })).toBe(true)
    expect(eventHasVisit({ actionType: 'CUSTOM', category: 'service' })).toBe(true)
  })

  it('gives no visit step to events that are renewed, paid, bought or a warranty', () => {
    expect(eventHasVisit({ actionType: 'RENEW', category: 'insurance' })).toBe(false)
    expect(eventHasVisit({ actionType: 'PAY', category: 'permit' })).toBe(false)
    expect(eventHasVisit({ actionType: 'PURCHASE', category: 'vignette' })).toBe(false)
    expect(eventHasVisit({ actionType: 'INSPECT', category: 'warranty' })).toBe(false)
  })

  it('asks to book only where the event is a garage visit', () => {
    expect(reminderAction({ actionType: 'INSPECT', category: 'inspection' })).toBe('BOOK')
    expect(reminderAction({ actionType: 'BOOK', category: 'service' })).toBe('BOOK')
    expect(reminderAction({ actionType: 'RENEW', category: 'insurance' })).toBe('RENEW')
    expect(reminderAction({ actionType: 'PAY', category: 'permit' })).toBe('PAY')
    expect(reminderAction({ actionType: 'PURCHASE', category: 'vignette' })).toBe('PURCHASE')
    expect(reminderAction({ actionType: 'INSPECT', category: 'warranty' })).toBe('WARRANTY')
    expect(reminderAction({ actionType: 'CUSTOM', category: 'service' })).toBe('NEUTRAL')
  })
})

describe('local dates', () => {
  it('reads the date and time in Europe/Bratislava', () => {
    expect(localDateISO('2027-01-09T23:30:00Z')).toBe('2027-01-10')
    expect(localTime('2027-01-08T08:30:00Z')).toBe('09:30')
    expect(localTime('2027-07-08T07:30:00Z')).toBe('09:30')
  })

  it('counts calendar days, not 24-hour blocks', () => {
    expect(localDaysBetween('2027-01-09T11:30:00Z', '2027-01-10T07:00:00Z')).toBe(1)
    expect(localDaysBetween('2027-01-10T06:00:00Z', '2027-01-10T20:00:00Z')).toBe(0)
    expect(localDaysBetween('2027-01-12T06:00:00Z', '2027-01-10T20:00:00Z')).toBe(-2)
    expect(localDaysBetween('2027-03-20T11:30:00Z', '2027-04-03T00:00:00Z')).toBe(14)
  })
})

function delivery(over: {
  actionType?: string
  category?: string
  nickname?: string | null
  make?: string | null
  model?: string | null
  dueDate?: Date | null
  visit?: { scheduledAt: Date; provider: { name: string } | null }
}): DeliveryContext {
  return {
    occurrence: {
      recurringEventId: 'event-1',
      dueDate: over.dueDate === undefined ? new Date('2027-01-09T23:00:00Z') : over.dueDate,
      recurringEvent: {
        actionType: over.actionType ?? 'INSPECT',
        category: over.category ?? 'inspection',
      },
      vehicle: {
        registration: 'BL001AA',
        nickname: over.nickname ?? null,
        make: over.make === undefined ? 'KIA' : over.make,
        model: over.model === undefined ? 'Rio' : over.model,
      },
      appointments: over.visit ? [over.visit] : [],
    },
  } as unknown as DeliveryContext
}

describe('reminder details', () => {
  const now = new Date('2026-12-27T11:30:00Z')

  it('names the vehicle, the due date and the days left', () => {
    expect(reminderDetails(delivery({}), now)).toEqual({
      action: 'BOOK',
      vehicle: 'KIA Rio',
      plate: 'BL001AA',
      dueDate: '2027-01-10',
      daysLeft: 14,
      visit: undefined,
    })
  })

  it('prefers the nickname and copes with a vehicle that has no make or model', () => {
    expect(reminderDetails(delivery({ nickname: 'Služobné' }), now).vehicle).toBe('Služobné')
    expect(reminderDetails(delivery({ make: null, model: null }), now).vehicle).toBeUndefined()
  })

  it('adds the booked visit with its place', () => {
    const d = delivery({
      visit: {
        scheduledAt: new Date('2027-01-08T08:30:00Z'),
        provider: { name: 'STK Bratislava' },
      },
    })
    expect(reminderDetails(d, new Date('2027-01-07T11:30:00Z')).visit).toEqual({
      date: '2027-01-08',
      time: '09:30',
      daysLeft: 1,
      place: 'STK Bratislava',
    })
  })

  it('sends the action of a no-visit event and leaves out a missing due date', () => {
    const d = delivery({ actionType: 'PURCHASE', category: 'vignette', dueDate: null })
    expect(reminderDetails(d, now)).toMatchObject({
      action: 'PURCHASE',
      dueDate: undefined,
      daysLeft: undefined,
    })
  })
})
