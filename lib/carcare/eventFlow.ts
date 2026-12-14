// How an event is handled, in one place for the event page, the reminder card and the
// reminder texts. An event with a visit has three steps (date, visit, done); one that is
// only renewed, paid or bought has two, and so has a warranty, which simply runs out.

export type EventShape = { actionType: string; category: string }

// What the first reminder asks for. BOOK covers a garage visit, NEUTRAL an event created
// by hand, where the app cannot know what has to be done.
export type ReminderAction = 'BOOK' | 'RENEW' | 'PAY' | 'PURCHASE' | 'WARRANTY' | 'NEUTRAL'

const VISIT_ACTIONS = ['BOOK', 'INSPECT', 'CUSTOM']
const WARRANTY_CATEGORY = 'warranty'

export function eventHasVisit(event: EventShape): boolean {
  return VISIT_ACTIONS.includes(event.actionType) && event.category !== WARRANTY_CATEGORY
}

export function reminderAction(event: EventShape): ReminderAction {
  if (event.category === WARRANTY_CATEGORY) return 'WARRANTY'
  switch (event.actionType) {
    case 'BOOK':
    case 'INSPECT':
      return 'BOOK'
    case 'RENEW':
      return 'RENEW'
    case 'PAY':
      return 'PAY'
    case 'PURCHASE':
      return 'PURCHASE'
    default:
      return 'NEUTRAL'
  }
}
