'use client'

import { useState, useRef, useEffect } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { Link, useRouter } from '@/i18n/routing'
import { formatDate, formatDateTime } from '@/lib/carcare/datetime'
import { eventHasVisit, reminderAction } from '@/lib/carcare/eventFlow'
import InfoTip from './InfoTip'
import {
  ArrowLeft,
  Info,
  Bell,
  ClipboardList,
  ChevronDown,
  History,
  Loader2,
  Mail,
  MessageSquare,
  Smartphone,
  AppWindow,
  User as UserIcon,
  Check,
  X,
  Trash2,
  AlertTriangle,
} from 'lucide-react'

type Channel = 'EMAIL' | 'SMS' | 'PUSH' | 'IN_APP'

export interface EventDetailData {
  canModify?: boolean
  event: {
    id: string
    name: string
    category: string
    kind: string
    actionType: string
    recurrenceType: string
    intervalMonths: number | null
    intervalDays: number | null
    intervalKm: number | null
    seasonalMonth: number | null
    seasonalDay: number | null
    expectedCost: number | null
    currency: string | null
    tyreSize: string | null
    paused: boolean
    responsibleUserId: string | null
    preferredProviderId: string | null
    responsibleUser: { id: string; name: string } | null
  }
  vehicle: {
    id: string
    registration: string
    nickname: string | null
    make: string | null
    model: string | null
  }
  current: {
    id: string
    status: string
    dueDate: string | null
    dueMileage: number | null
    actualCost: number | null
    notes: string | null
    overdue: boolean
    appointment: { scheduledAt: string; provider: { id: string; name: string } | null } | null
  } | null
  history: {
    id: string
    completedAt: string | null
    completedMileage: number | null
    cost: number | null
    currency: string | null
    notes: string | null
  }[]
  rules: {
    stage: string
    active: boolean
    leadDays: number
    channels: Channel[]
    repeatUntilActioned: boolean
    repeatEveryDays: number | null
  }[]
  defaultRules: {
    stage: string
    leadDays: number
    channels: Channel[]
    repeatUntilActioned: boolean
    repeatEveryDays: number | null
  }[]
  members: { userId: string; name: string }[]
  providers: { id: string; name: string }[]
  recipientIds: string[]
  excludedRecipientIds: string[]
  upcomingNotifications: { at: string; stages: string[]; channels: Channel[] }[]
}

const RECURRENCE_KEYS: Record<string, string> = {
  ONE_TIME: 'ev.recOneTime',
  FIXED_INTERVAL: 'ev.recFixedInterval',
  AFTER_COMPLETION: 'ev.recAfterCompletion',
  SEASONAL: 'ev.recSeasonal',
  MILEAGE: 'ev.recMileage',
  DATE_OR_MILEAGE: 'ev.recDateOrMileage',
}

const STAGE_UI: {
  stage: string
  labelKey: string
  hintKey: string
  lead?: boolean
  overdue?: boolean
}[] = [
  {
    stage: 'BOOKING',
    labelKey: 'ev.stageBookingLabel',
    hintKey: 'ev.stageBookingHint',
    lead: true,
  },
  {
    stage: 'APPOINTMENT',
    labelKey: 'ev.stageAppointmentLabel',
    hintKey: 'ev.stageAppointmentHint',
    lead: true,
  },
  {
    stage: 'DEADLINE',
    labelKey: 'ev.stageDeadlineLabel',
    hintKey: 'ev.stageDeadlineHint',
    lead: true,
  },
  {
    stage: 'OVERDUE',
    labelKey: 'ev.stageOverdueLabel',
    hintKey: 'ev.stageOverdueHint',
    overdue: true,
  },
  {
    stage: 'COMPLETION',
    labelKey: 'ev.stageCompletionLabel',
    hintKey: 'ev.stageCompletionHint',
  },
]

const CHANNELS: { key: Channel; labelKey: string; icon: React.ReactNode }[] = [
  { key: 'EMAIL', labelKey: 'ev.chEmail', icon: <Mail className="w-4 h-4" /> },
  { key: 'SMS', labelKey: 'ev.chSms', icon: <MessageSquare className="w-4 h-4" /> },
  { key: 'PUSH', labelKey: 'ev.chPush', icon: <Smartphone className="w-4 h-4" /> },
  { key: 'IN_APP', labelKey: 'ev.chInApp', icon: <AppWindow className="w-4 h-4" /> },
]

const input =
  'w-full bg-pictus-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-pictus-white focus:border-pictus-lime/50 focus:outline-none [&::-webkit-calendar-picker-indicator]:opacity-70 [&::-webkit-calendar-picker-indicator]:hover:opacity-100 [&::-webkit-calendar-picker-indicator]:cursor-pointer'
const label = 'block text-sm text-gray-400 mb-1.5'

function Toggle({
  on,
  onClick,
  disabled,
}: {
  on: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`shrink-0 w-11 h-6 rounded-full transition-colors relative ${on ? 'bg-pictus-lime' : 'bg-white/15'} disabled:opacity-50`}
      aria-pressed={on}
    >
      <span
        className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`}
      />
    </button>
  )
}

export default function CarCareEventDetailView({
  data,
  reload,
}: {
  data: EventDetailData
  reload?: () => void
}) {
  const t = useTranslations('CarCare')
  const locale = useLocale()
  const router = useRouter()
  const fmt = (iso: string | null) => formatDate(iso)
  const fmtDateTime = (iso: string) => formatDateTime(iso)
  // An event without a visit has no visit reminder. The first reminder is about booking
  // only where the event is a garage visit; elsewhere that row gets a neutral name.
  const visitEvent = eventHasVisit(data.event) || !!data.current?.appointment
  const stageRows = visitEvent ? STAGE_UI : STAGE_UI.filter((s) => s.stage !== 'APPOINTMENT')
  const bookingEvent = reminderAction(data.event) === 'BOOK'
  const stageText = (s: (typeof STAGE_UI)[number]) =>
    !bookingEvent && s.stage === 'BOOKING'
      ? { label: t('ev.stageAheadLabel'), hint: t('ev.stageAheadHint') }
      : { label: t(s.labelKey), hint: t(s.hintKey) }
  const stageLabel = (stage: string) => {
    const s = STAGE_UI.find((x) => x.stage === stage)
    return s ? stageText(s).label : stage
  }
  const canModify = data.canModify !== false
  type Step = 'date' | 'visit' | 'done'
  type Section = 'notif' | 'details' | 'history'
  const [stepChoice, setStepChoice] = useState<Step | null>(null)
  const [section, setSection] = useState<Section | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const deleteEvent = async () => {
    setDeleting(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/carcare/events/${data.event.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('delete failed')
      router.push(`/client/my-fleet/vehicles/${data.vehicle.id}`)
    } catch {
      setMsg(t('ev.deleteFailed'))
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const vehName =
    data.vehicle.nickname ||
    [data.vehicle.make, data.vehicle.model].filter(Boolean).join(' ') ||
    data.vehicle.registration
  const vehLine =
    vehName === data.vehicle.registration ? vehName : `${vehName} · ${data.vehicle.registration}`

  // Termín tab state
  const [name, setName] = useState(data.event.name)
  const [recurrenceType, setRecurrenceType] = useState(data.event.recurrenceType)
  const [intervalMonths, setIntervalMonths] = useState(data.event.intervalMonths?.toString() ?? '')
  const [intervalKm, setIntervalKm] = useState(data.event.intervalKm?.toString() ?? '')
  const [seasonalMonth, setSeasonalMonth] = useState(data.event.seasonalMonth?.toString() ?? '')
  const [seasonalDay, setSeasonalDay] = useState(data.event.seasonalDay?.toString() ?? '')
  const [dueDate, setDueDate] = useState(
    data.current?.dueDate ? data.current.dueDate.slice(0, 10) : '',
  )
  const [responsibleUserId, setResponsibleUserId] = useState(
    data.event.responsibleUserId ?? (data.members.length === 1 ? data.members[0].userId : ''),
  )
  const [preferredProviderId, setPreferredProviderId] = useState(
    data.event.preferredProviderId ?? '',
  )
  const [expectedCost, setExpectedCost] = useState(data.event.expectedCost?.toString() ?? '')
  const isTyres = data.event.category === 'tyres'
  const [tyreSize, setTyreSize] = useState(data.event.tyreSize ?? '')
  const [notes, setNotes] = useState(data.current?.notes ?? '')

  // Notifikácie tab state, mirroring what the scheduler does per reminder: the event's own
  // rule wins (a switched-off own rule means off), otherwise the org-wide default applies.
  const STAGE_DEFAULTS: Record<string, number> = { BOOKING: 14, APPOINTMENT: 1, DEADLINE: 3 }
  type RuleShape = EventDetailData['defaultRules'][number]
  const ownRule = (stage: string) => data.rules.find((r) => r.stage === stage)
  const defaultRule = (stage: string) => data.defaultRules.find((r) => r.stage === stage)
  const effectiveRules: RuleShape[] = STAGE_UI.flatMap((s) => {
    const own = ownRule(s.stage)
    const live = own ? (own.active ? own : undefined) : defaultRule(s.stage)
    return live ? [live] : []
  })
  const inherited = data.rules.length === 0 && data.defaultRules.length > 0
  const stagesFrom = (src: RuleShape[]) => {
    const init: Record<string, { active: boolean; leadDays: number }> = {}
    for (const s of STAGE_UI) {
      const r = src.find((x) => x.stage === s.stage)
      init[s.stage] = {
        active: !!r,
        leadDays:
          (r ?? ownRule(s.stage) ?? defaultRule(s.stage))?.leadDays ?? STAGE_DEFAULTS[s.stage] ?? 0,
      }
    }
    return init
  }
  const channelsFrom = (src: RuleShape[]) => {
    const set = new Set<Channel>()
    src.forEach((r) => r.channels.forEach((c) => set.add(c)))
    if (set.size === 0) set.add('IN_APP')
    return set
  }
  const [stages, setStages] = useState<Record<string, { active: boolean; leadDays: number }>>(() =>
    stagesFrom(effectiveRules),
  )
  const [channels, setChannels] = useState<Set<Channel>>(() => channelsFrom(effectiveRules))
  const [repeatOn, setRepeatOn] = useState(effectiveRules.some((r) => r.repeatUntilActioned))
  const [repeatDays, setRepeatDays] = useState(
    (effectiveRules.find((r) => r.repeatEveryDays)?.repeatEveryDays ?? 3).toString(),
  )
  const [notifActive, setNotifActive] = useState(effectiveRules.length > 0)
  // What saving does to the event's own rules: 'keep' leaves them untouched (nothing was
  // changed on an event that follows the defaults), 'inherit' removes them so the event
  // follows the defaults again, 'custom' stores the switches shown here for this event.
  const initialRulesMode = data.rules.length > 0 ? 'custom' : 'keep'
  const [rulesMode, setRulesMode] = useState<'keep' | 'inherit' | 'custom'>(initialRulesMode)
  const customize = () => setRulesMode('custom')
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set(data.excludedRecipientIds))
  const recipientPool = (() => {
    const ids = new Set<string>(data.recipientIds)
    if (data.event.responsibleUserId) ids.add(data.event.responsibleUserId)
    return [...ids].map((id) => ({
      userId: id,
      name: data.members.find((m) => m.userId === id)?.name ?? id,
    }))
  })()

  const DEFAULT_ACTIVE = new Set(['BOOKING', 'APPOINTMENT', 'DEADLINE'])
  const resetDefaults = () => {
    if (data.defaultRules.length > 0) {
      setStages(stagesFrom(data.defaultRules))
      setChannels(channelsFrom(data.defaultRules))
      setRepeatOn(data.defaultRules.some((r) => r.repeatUntilActioned))
      setNotifActive(true)
      setRulesMode('inherit')
    } else {
      const init: Record<string, { active: boolean; leadDays: number }> = {}
      for (const s of STAGE_UI)
        init[s.stage] = {
          active: DEFAULT_ACTIVE.has(s.stage),
          leadDays: STAGE_DEFAULTS[s.stage] ?? 0,
        }
      setStages(init)
      setChannels(new Set<Channel>(['IN_APP', 'EMAIL']))
      setRepeatOn(false)
      setNotifActive(true)
      setRulesMode('custom')
    }
    setMsg(t('ev.defaultsRestored'))
  }
  const cancelNotif = () => {
    setStages(stagesFrom(effectiveRules))
    setChannels(channelsFrom(effectiveRules))
    setRepeatOn(effectiveRules.some((r) => r.repeatUntilActioned))
    setNotifActive(effectiveRules.length > 0)
    setRulesMode(initialRulesMode)
    setMsg(null)
  }

  // Návšteva / Dokončenie
  const [apptAt, setApptAt] = useState('')
  const [apptProvider, setApptProvider] = useState(data.event.preferredProviderId ?? '')
  const [apptCost, setApptCost] = useState('')
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const [doneDate, setDoneDate] = useState(new Date().toISOString().slice(0, 10))
  const [doneMileage, setDoneMileage] = useState('')
  const [doneCost, setDoneCost] = useState('')
  const [doneNotes, setDoneNotes] = useState('')

  const after = (res: Response, okMsg: string) => {
    if (res.ok) {
      setMsg(okMsg)
      reload?.()
      // Back to the step that is now next, with the settings closed, so the editing form
      // doesn't linger after a save — the tiny inline "Saved" over an unchanged form read
      // as "did it save?".
      setStepChoice(null)
      setSection(null)
    } else {
      setMsg(t('ev.saveFailed'))
    }
  }

  // Number fields: select the current value on focus so typing replaces it, instead of the
  // typed digits piling up next to a leading 0 (e.g. "0" + "1" showing "01").
  const selectOnFocus = (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select()

  // When a save message appears, scroll the banner into view — on a long form (Notifikácie)
  // the user is usually at the bottom by the save button, so otherwise it flashes off-screen.
  const msgRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (msg) msgRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [msg])

  const needsMonths = ['FIXED_INTERVAL', 'AFTER_COMPLETION', 'DATE_OR_MILEAGE'].includes(
    recurrenceType,
  )
  const needsKm = ['MILEAGE', 'DATE_OR_MILEAGE'].includes(recurrenceType)
  const needsSeasonal = recurrenceType === 'SEASONAL'
  // MILEAGE recurs on odometer, not a date; everything else needs a due date to drive reminders.
  const needsDueDate = recurrenceType !== 'MILEAGE'
  const hasIntervalDays = data.event.intervalDays != null

  const saveTermin = async () => {
    // Guard the fields the scheduler and recurrence engine depend on: without them reminders
    // never fire, and rolling to the next occurrence would throw.
    if (needsDueDate && !dueDate) {
      setMsg(t('ev.dueDateRequired'))
      return
    }
    if (needsMonths && !hasIntervalDays && !(Number(intervalMonths) >= 1)) {
      setMsg(t('ev.intervalMonthsRequired'))
      return
    }
    if (needsKm && !(Number(intervalKm) >= 1)) {
      setMsg(t('ev.intervalKmRequired'))
      return
    }
    if (
      needsSeasonal &&
      !(
        Number(seasonalMonth) >= 1 &&
        Number(seasonalMonth) <= 12 &&
        Number(seasonalDay) >= 1 &&
        Number(seasonalDay) <= 31
      )
    ) {
      setMsg(t('ev.seasonalRequired'))
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/carcare/events/${data.event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || data.event.name,
          recurrenceType,
          intervalMonths: needsMonths && intervalMonths ? Number(intervalMonths) : null,
          intervalKm: needsKm && intervalKm ? Number(intervalKm) : null,
          seasonalMonth: needsSeasonal && seasonalMonth ? Number(seasonalMonth) : null,
          seasonalDay: needsSeasonal && seasonalDay ? Number(seasonalDay) : null,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          responsibleUserId: responsibleUserId || null,
          preferredProviderId: preferredProviderId || null,
          expectedCost: expectedCost ? Number(expectedCost) : null,
          ...(isTyres ? { tyreSize: tyreSize.trim() || null } : {}),
          notes: notes.trim() || null,
        }),
      })
      after(res, t('ev.saved'))
    } finally {
      setBusy(false)
    }
  }

  const saveNotif = async () => {
    if (notifActive && repeatOn && !(Number(repeatDays) >= 1)) {
      setMsg(t('ev.repeatDaysRequired'))
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      // IN_APP is the always-on baseline channel (not shown as a toggle), so always include it.
      const chans = [...new Set<Channel>([...channels, 'IN_APP'])]
      // A switched-off reminder is stored too (active: false), so it stays off for this
      // event even when the same reminder is on in the organisation defaults.
      const rules =
        rulesMode === 'keep'
          ? undefined
          : rulesMode === 'inherit'
            ? []
            : STAGE_UI.map((s) => ({
                stage: s.stage,
                active: notifActive && stages[s.stage].active,
                leadDays: s.lead ? stages[s.stage].leadDays : 0,
                channels: chans,
                repeatUntilActioned: repeatOn && (s.stage === 'OVERDUE' || s.stage === 'BOOKING'),
                repeatEveryDays: repeatOn ? Number(repeatDays) : null,
              }))
      const res = await fetch(`/api/carcare/events/${data.event.id}/notifications`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rules,
          excludedRecipientIds: [...excluded],
        }),
      })
      after(res, t('ev.notifSaved'))
    } finally {
      setBusy(false)
    }
  }

  const book = async () => {
    if (!apptAt) {
      setMsg(t('ev.enterVisit'))
      return
    }
    // Booking replaces any existing booking — ask first so a visit isn't overwritten silently.
    if (data.current?.appointment && !confirmOverwrite) {
      setConfirmOverwrite(true)
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/carcare/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          occurrenceId: data.current?.id,
          scheduledAt: new Date(apptAt).toISOString(),
          providerId: apptProvider || null,
          estimatedCost: apptCost ? Number(apptCost) : null,
        }),
      })
      after(res, t('ev.visitScheduled'))
    } finally {
      setBusy(false)
      setConfirmOverwrite(false)
    }
  }

  const complete = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/carcare/occurrences/${data.current?.id}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: doneDate ? new Date(doneDate).toISOString() : undefined,
          mileage: doneMileage ? Number(doneMileage) : null,
          cost: doneCost ? Number(doneCost) : null,
          notes: doneNotes.trim() || null,
        }),
      })
      after(res, t('ev.markedDone'))
    } finally {
      setBusy(false)
    }
  }

  const statusBadge = () => {
    if (!data.current) return null
    if (data.current.overdue) {
      const d = data.current.dueDate
        ? Math.round((new Date(data.current.dueDate).getTime() - Date.now()) / 86400000)
        : null
      return (
        <span className="text-xs px-2.5 py-1 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">
          {d != null ? t('badge.overdueDays', { d }) : t('ev.stOverdue')}
        </span>
      )
    }
    const map: Record<string, string> = {
      ARRANGED: 'ev.stArranged',
      ACTION_REQUIRED: 'ev.stActionRequired',
      UPCOMING: 'ev.stUpcoming',
    }
    const tone =
      data.current.status === 'ARRANGED'
        ? 'bg-pictus-lime/15 text-pictus-lime border-pictus-lime/30'
        : data.current.status === 'ACTION_REQUIRED'
          ? 'bg-red-500/15 text-red-300 border-red-500/30'
          : 'bg-white/5 text-gray-300 border-white/10'
    return (
      <span className={`text-xs px-2.5 py-1 rounded-full border ${tone}`}>
        {map[data.current.status] ? t(map[data.current.status]) : data.current.status}
      </span>
    )
  }

  // The numbered steps are the things you do, in order, for the current occurrence. Events
  // that are only renewed, paid or bought have no garage visit, so they get two steps.
  const finished = !data.current
  const hasVisitStep = visitEvent
  const dateSet =
    !!data.current?.dueDate ||
    (data.event.recurrenceType === 'MILEAGE' && data.current?.dueMileage != null)
  const visitBooked = !!data.current?.appointment
  const nextStep: Step = !dateSet ? 'date' : hasVisitStep && !visitBooked ? 'visit' : 'done'
  const step: Step = stepChoice === 'visit' && !hasVisitStep ? nextStep : (stepChoice ?? nextStep)

  const dateValue = data.current?.dueDate
    ? fmt(data.current.dueDate) +
      (data.event.intervalMonths
        ? ` · ${t('ev.monthsSuffix', { n: data.event.intervalMonths })}`
        : '')
    : data.current?.dueMileage != null
      ? `${data.current.dueMileage.toLocaleString(locale)} km`
      : t('ev.stepDateNone')
  const steps: { k: Step; label: string; value: string; done: boolean }[] = [
    {
      k: 'date',
      label: t('ev.stepDate'),
      value: finished ? '' : dateValue,
      done: finished || dateSet,
    },
    ...(hasVisitStep
      ? [
          {
            k: 'visit' as const,
            label: t('ev.tabNavsteva'),
            value: data.current?.appointment
              ? fmtDateTime(data.current.appointment.scheduledAt)
              : finished
                ? ''
                : t('ev.stepVisitNone'),
            done: finished || visitBooked,
          },
        ]
      : []),
    {
      k: 'done',
      label: t('ev.stepDone'),
      value:
        finished && data.history[0]?.completedAt
          ? fmt(data.history[0].completedAt)
          : t('ev.stepDoneNone'),
      done: finished,
    },
  ]
  const stepText: Record<Step, { title: string; hint: string }> = {
    date: { title: t('ev.stepDateTitle'), hint: t('ev.stepDateHint') },
    visit: { title: t('ev.stepVisitTitle'), hint: t('ev.stepVisitHint') },
    done: { title: t('ev.stepDoneTitle'), hint: t('ev.stepDoneHint') },
  }

  const remindersSummary = data.upcomingNotifications[0]
    ? t('ev.remindersNext', { date: fmtDateTime(data.upcomingNotifications[0].at) })
    : effectiveRules.length === 0
      ? t('ev.remindersOff')
      : t('ev.remindersNone')
  const detailsSummary =
    [
      data.event.responsibleUser?.name,
      data.event.expectedCost != null ? `${data.event.expectedCost} €` : null,
      isTyres ? data.event.tyreSize : null,
      data.current?.notes,
    ]
      .filter(Boolean)
      .join(' · ') || '—'
  const historySummary =
    data.history.length > 0
      ? t('ev.historySummary', {
          count: data.history.length,
          date: fmt(data.history[0].completedAt),
        })
      : t('ev.historyEmpty')

  const sectionRow = (k: Section, icon: React.ReactNode, title: string, summary: string) => (
    <button
      onClick={() => {
        setSection(section === k ? null : k)
        setMsg(null)
      }}
      aria-expanded={section === k}
      className="w-full flex items-center gap-3 p-4 bg-pictus-onyx900 rounded-2xl border border-white/[0.06] hover:border-white/20 transition-colors text-left"
    >
      <span className="text-gray-400 shrink-0">{icon}</span>
      <span className="font-medium shrink-0">{title}</span>
      <span className="min-w-0 flex-1 text-right text-sm text-gray-400 truncate">{summary}</span>
      <ChevronDown
        className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${section === k ? 'rotate-180' : ''}`}
      />
    </button>
  )

  const saveButton = canModify && (
    <button
      onClick={saveTermin}
      disabled={busy}
      className="w-full bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600 disabled:opacity-50 inline-flex items-center justify-center gap-2"
    >
      {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : t('common.save')}
    </button>
  )

  return (
    <div className="min-h-screen bg-pictus-black text-pictus-white font-brutal-milk pb-24">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8">
        <Link
          href={`/client/my-fleet/vehicles/${data.vehicle.id}`}
          className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-pictus-white mb-4"
        >
          <ArrowLeft className="w-4 h-4" /> {vehName}
        </Link>

        <header className="mb-5 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl font-light">{data.event.name}</h1>
              {statusBadge()}
            </div>
            <p className="text-gray-400 mt-1">
              {vehLine} ·{' '}
              {data.event.kind === 'LEGAL' ? t('ev.typeLegal') : t('ev.typeRecommended')}
            </p>
          </div>
          {canModify && !confirmDelete && (
            <button
              onClick={() => setConfirmDelete(true)}
              aria-label={t('ev.delete')}
              className="shrink-0 inline-flex items-center gap-2 text-sm text-red-400 border border-red-500/30 rounded-xl px-3 py-2 hover:bg-red-500/10"
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">{t('ev.delete')}</span>
            </button>
          )}
        </header>

        {confirmDelete && (
          <div className="mb-5 rounded-2xl bg-red-500/10 border border-red-500/30 p-4 space-y-3">
            <p className="text-sm text-gray-200">{t('ev.deleteConfirm')}</p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setConfirmDelete(false)}
                className="px-4 py-2.5 rounded-xl border border-white/10 text-pictus-white hover:bg-white/5"
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={deleteEvent}
                disabled={deleting}
                className="inline-flex items-center justify-center gap-2 bg-red-500/90 text-white font-semibold px-5 py-2.5 rounded-xl hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" /> {t('ev.deleteConfirmBtn')}
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {msg && (
          <div
            ref={msgRef}
            className={`mb-4 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm ${
              msg === t('ev.saveFailed')
                ? 'bg-red-500/15 border border-red-500/30 text-red-200'
                : 'bg-pictus-lime/15 border border-pictus-lime/30 text-pictus-lime'
            }`}
          >
            {msg === t('ev.saveFailed') ? (
              <X className="w-4 h-4 shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            {msg}
          </div>
        )}

        <div className={`grid gap-2 mb-4 ${steps.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {steps.map((s, i) => {
            const selected = !finished && step === s.k
            const isNext = !finished && nextStep === s.k
            return (
              <button
                key={s.k}
                onClick={() => {
                  setStepChoice(s.k)
                  setMsg(null)
                }}
                disabled={finished}
                aria-current={selected ? 'step' : undefined}
                className={`min-w-0 text-left flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-2xl bg-pictus-onyx900 border-2 transition-colors ${
                  selected ? 'border-pictus-lime' : 'border-white/[0.06] hover:border-white/20'
                }`}
              >
                <span
                  className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-2xl font-semibold ${
                    s.done
                      ? 'bg-pictus-lime/15 text-pictus-lime'
                      : isNext
                        ? 'bg-pictus-lime text-pictus-black'
                        : 'bg-white/5 text-gray-400'
                  }`}
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-medium text-pictus-white">
                    {s.label}
                    {s.done && <Check className="w-4 h-4 text-pictus-lime shrink-0" />}
                  </span>
                  {s.value && (
                    <span className="block text-sm text-gray-400 line-clamp-2">{s.value}</span>
                  )}
                </span>
              </button>
            )
          })}
        </div>

        {finished ? (
          <div className="mb-6 flex items-center gap-2 rounded-2xl bg-pictus-lime/10 border border-pictus-lime/30 p-4 text-sm text-pictus-lime">
            <Check className="w-4 h-4 shrink-0" /> {t('ev.stepAllDone')}
          </div>
        ) : (
          <div className="mb-6 bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5 space-y-4">
            <div>
              <h2 className="text-lg font-medium">
                {steps.findIndex((s) => s.k === step) + 1}. {stepText[step].title}
              </h2>
              <p className="text-sm text-gray-400">{stepText[step].hint}</p>
            </div>

            {step === 'date' && (
              <>
                <div>
                  <label className={label}>{t('ev.rowDue')}</label>
                  <input
                    type="date"
                    className={input}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    disabled={!canModify}
                  />
                </div>
                <div>
                  <label className={label}>{t('ev.rowRecurrence')}</label>
                  <select
                    className={input}
                    value={recurrenceType}
                    onChange={(e) => setRecurrenceType(e.target.value)}
                    disabled={!canModify}
                  >
                    {Object.entries(RECURRENCE_KEYS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {t(v)}
                      </option>
                    ))}
                  </select>
                </div>
                {needsMonths && !hasIntervalDays && (
                  <div>
                    <label className={label}>{t('ev.fieldIntervalMonths')}</label>
                    <input
                      type="number"
                      min={1}
                      onFocus={selectOnFocus}
                      className={input}
                      value={intervalMonths}
                      onChange={(e) => setIntervalMonths(e.target.value.replace(/[^0-9]/g, ''))}
                      disabled={!canModify}
                    />
                  </div>
                )}
                {needsKm && (
                  <div>
                    <label className={label}>{t('ev.fieldIntervalKm')}</label>
                    <input
                      type="number"
                      min={1}
                      onFocus={selectOnFocus}
                      className={input}
                      value={intervalKm}
                      onChange={(e) => setIntervalKm(e.target.value.replace(/[^0-9]/g, ''))}
                      disabled={!canModify}
                    />
                  </div>
                )}
                {needsSeasonal && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={label}>{t('ev.fieldSeasonalMonth')}</label>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        onFocus={selectOnFocus}
                        className={input}
                        value={seasonalMonth}
                        onChange={(e) => setSeasonalMonth(e.target.value.replace(/[^0-9]/g, ''))}
                        disabled={!canModify}
                      />
                    </div>
                    <div>
                      <label className={label}>{t('ev.fieldSeasonalDay')}</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        onFocus={selectOnFocus}
                        className={input}
                        value={seasonalDay}
                        onChange={(e) => setSeasonalDay(e.target.value.replace(/[^0-9]/g, ''))}
                        disabled={!canModify}
                      />
                    </div>
                  </div>
                )}
                {saveButton}
              </>
            )}

            {step === 'visit' && (
              <>
                {data.current?.appointment && (
                  <div className="rounded-xl bg-pictus-lime/10 border border-pictus-lime/30 p-3 text-sm text-pictus-lime">
                    {t('ev.scheduledFor', {
                      date: fmtDateTime(data.current.appointment.scheduledAt),
                    })}
                    {data.current.appointment.provider
                      ? ` · ${data.current.appointment.provider.name}`
                      : ''}
                  </div>
                )}
                <div>
                  <label className={label}>{t('ev.fieldVisitDateTime')}</label>
                  <input
                    type="datetime-local"
                    className={input}
                    value={apptAt}
                    onChange={(e) => setApptAt(e.target.value)}
                    disabled={!canModify}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={label}>{t('ev.fieldProvider')}</label>
                    <select
                      className={input}
                      value={apptProvider}
                      onChange={(e) => setApptProvider(e.target.value)}
                      disabled={!canModify}
                    >
                      <option value="">—</option>
                      {data.providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={label}>{t('ev.fieldEstCostEur')}</label>
                    <input
                      type="number"
                      onFocus={selectOnFocus}
                      className={input}
                      value={apptCost}
                      onChange={(e) => setApptCost(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                </div>
                {canModify &&
                  (confirmOverwrite ? (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-3">
                      <div className="flex items-start gap-2 text-sm text-amber-200">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>
                          {t('ev.overwriteBookingWarning', {
                            date: data.current?.appointment
                              ? fmtDateTime(data.current.appointment.scheduledAt)
                              : '',
                          })}
                        </p>
                      </div>
                      <div className="flex gap-2 justify-end">
                        <button
                          onClick={() => setConfirmOverwrite(false)}
                          disabled={busy}
                          className="px-4 py-2.5 rounded-xl border border-white/10 text-pictus-white hover:bg-white/5 disabled:opacity-50"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          onClick={book}
                          disabled={busy}
                          className="inline-flex items-center justify-center gap-2 bg-amber-500 text-pictus-black font-semibold px-5 py-2.5 rounded-xl hover:bg-amber-400 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            t('ev.overwriteBookingConfirm')
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={book}
                      disabled={busy || !data.current}
                      className="w-full bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : t('ev.confirmBooking')}
                    </button>
                  ))}
                {canModify && !data.current?.appointment && !confirmOverwrite && (
                  <button
                    onClick={() => setStepChoice('done')}
                    className="w-full text-sm text-gray-400 hover:text-pictus-white py-1"
                  >
                    {t('ev.skipStep')}
                  </button>
                )}
              </>
            )}

            {step === 'done' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={label}>{t('ev.fieldDate')}</label>
                    <input
                      type="date"
                      className={input}
                      value={doneDate}
                      onChange={(e) => setDoneDate(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                  <div>
                    <label className={label}>{t('ev.fieldMileageState')}</label>
                    <input
                      type="number"
                      onFocus={selectOnFocus}
                      className={input}
                      value={doneMileage}
                      onChange={(e) => setDoneMileage(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={label}>{t('ev.fieldPriceEur')}</label>
                    <input
                      type="number"
                      onFocus={selectOnFocus}
                      className={input}
                      value={doneCost}
                      onChange={(e) => setDoneCost(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                  <div>
                    <label className={label}>{t('ev.fieldNote')}</label>
                    <input
                      className={input}
                      value={doneNotes}
                      onChange={(e) => setDoneNotes(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                </div>
                {canModify && (
                  <button
                    onClick={complete}
                    disabled={busy || !data.current}
                    className="w-full bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : t('ev.markDone')}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        <div className="space-y-2">
          {sectionRow('notif', <Bell className="w-5 h-5" />, t('ev.tabNotif'), remindersSummary)}
          {section === 'notif' && (
            <div className="pt-2 pb-4 space-y-5">
              {data.current && (
                <div className="bg-pictus-lime/5 rounded-2xl border border-pictus-lime/20 p-5">
                  <div className="flex items-center gap-2 mb-1">
                    <Bell className="w-4 h-4 text-pictus-lime" />
                    <h3 className="text-sm font-medium text-pictus-lime">
                      {t('ev.upcomingNotifications')}
                    </h3>
                  </div>
                  <p className="text-xs text-gray-400 mb-3">{t('ev.upcomingNotificationsHint')}</p>
                  {data.upcomingNotifications.length > 0 ? (
                    <ul className="space-y-2">
                      {data.upcomingNotifications.map((n, i) => (
                        <li
                          key={i}
                          className="flex items-center justify-between gap-3 py-1.5 border-b border-white/[0.06] last:border-0"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-pictus-lime">
                              {fmtDateTime(n.at)}
                            </p>
                            <p className="text-xs text-gray-500 truncate">
                              {n.stages.map(stageLabel).join(' · ')}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 text-gray-400 shrink-0">
                            {n.channels.map((c) => {
                              const ch = CHANNELS.find((x) => x.key === c)
                              return (
                                <span key={c} title={ch ? t(ch.labelKey) : c}>
                                  {ch?.icon ?? c}
                                </span>
                              )
                            })}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-400">{t('ev.upcomingNotificationsNone')}</p>
                  )}
                </div>
              )}
              <div className="space-y-5">
                <div className="space-y-5 max-w-3xl">
                  {inherited && (
                    <div className="flex items-start gap-2 rounded-2xl bg-pictus-lime/5 border border-pictus-lime/20 p-4 text-sm text-gray-300">
                      <Info className="w-4 h-4 text-pictus-lime shrink-0 mt-0.5" />
                      <p>
                        {t('ev.inheritedNote')}{' '}
                        <Link
                          href="/client/my-fleet/notifications"
                          className="text-pictus-lime hover:text-pictus-lime600"
                        >
                          {t('recipients.manageDefaults')}
                        </Link>
                      </p>
                    </div>
                  )}
                  <div className="bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-medium">{t('ev.notifTitle')}</h2>
                        <p className="text-sm text-gray-400">{t('ev.notifSub')}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="hidden sm:inline text-xs text-gray-400">
                          {t('ev.masterToggle')}
                        </span>
                        <Toggle
                          on={notifActive}
                          disabled={!canModify}
                          onClick={() => {
                            customize()
                            setNotifActive((v) => !v)
                          }}
                        />
                      </div>
                    </div>
                    <div
                      className={`space-y-3 mt-4 ${notifActive ? '' : 'opacity-40 pointer-events-none'}`}
                    >
                      {stageRows.map((s) => (
                        <div
                          key={s.stage}
                          className="flex items-center gap-3 py-2 border-b border-white/[0.06] last:border-0"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-pictus-white text-sm font-medium inline-flex items-center gap-1.5">
                              {stageText(s).label}
                              <InfoTip text={stageText(s).hint} />
                            </p>
                            <p className="text-xs text-gray-500">{stageText(s).hint}</p>
                          </div>
                          {s.lead && stages[s.stage].active && (
                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                type="number"
                                onFocus={selectOnFocus}
                                className="w-16 bg-pictus-black/40 border border-white/10 rounded-lg px-2 py-1 text-sm text-pictus-white"
                                value={stages[s.stage].leadDays}
                                onChange={(e) => {
                                  customize()
                                  setStages((p) => ({
                                    ...p,
                                    [s.stage]: { ...p[s.stage], leadDays: Number(e.target.value) },
                                  }))
                                }}
                                disabled={!canModify}
                              />
                              <span className="text-xs text-gray-500">{t('ev.daysBefore')}</span>
                            </div>
                          )}
                          <Toggle
                            on={stages[s.stage].active}
                            disabled={!canModify}
                            onClick={() => {
                              customize()
                              setStages((p) => ({
                                ...p,
                                [s.stage]: { ...p[s.stage], active: !p[s.stage].active },
                              }))
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5">
                    <h2 className="font-medium mb-1">{t('ev.channelsTitle')}</h2>
                    <p className="text-sm text-gray-400 mb-4">{t('ev.channelsSub')}</p>
                    <div className={notifActive ? '' : 'opacity-40 pointer-events-none'}>
                      <div className="grid grid-cols-3 gap-2">
                        {CHANNELS.filter((c) => c.key !== 'IN_APP').map((c) => {
                          const on = channels.has(c.key)
                          return (
                            <button
                              key={c.key}
                              disabled={!canModify}
                              onClick={() => {
                                customize()
                                setChannels((prev) => {
                                  const n = new Set(prev)
                                  if (n.has(c.key)) n.delete(c.key)
                                  else n.add(c.key)
                                  return n
                                })
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-sm ${
                                on
                                  ? 'bg-pictus-lime/15 text-pictus-lime border-pictus-lime/30'
                                  : 'bg-white/5 text-gray-300 border-white/10'
                              } disabled:opacity-50`}
                            >
                              {c.icon} {t(c.labelKey)}
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-3 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-gray-500">
                          <Info className="w-3.5 h-3.5 shrink-0" /> {t('ev.verifiedContactsNote')}
                        </span>
                        <Link
                          href="/client/my-fleet/garage"
                          className="shrink-0 text-pictus-lime hover:text-pictus-lime600"
                        >
                          {t('ev.manageContacts')} →
                        </Link>
                      </div>
                    </div>
                  </div>

                  <div className="bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5">
                    <h2 className="font-medium mb-1">{t('recipients.title')}</h2>
                    <p className="text-sm text-gray-400 mb-4">{t('recipients.eventSubtitle')}</p>
                    {recipientPool.length === 0 ? (
                      <p className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                        <Info className="w-4 h-4 shrink-0" /> {t('recipients.empty')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {recipientPool.map((m) => {
                          const on = !excluded.has(m.userId)
                          return (
                            <button
                              key={m.userId}
                              type="button"
                              disabled={!canModify}
                              onClick={() =>
                                setExcluded((prev) => {
                                  const n = new Set(prev)
                                  if (n.has(m.userId)) n.delete(m.userId)
                                  else n.add(m.userId)
                                  return n
                                })
                              }
                              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-sm ${
                                on
                                  ? 'bg-pictus-lime/15 text-pictus-white border-pictus-lime/30'
                                  : 'bg-white/5 text-gray-500 border-white/10'
                              } disabled:opacity-50`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <UserIcon className="w-4 h-4 shrink-0 text-gray-400" />
                                <span className="truncate">{m.name}</span>
                              </span>
                              {on && <Check className="w-4 h-4 text-pictus-lime shrink-0" />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                    <Link
                      href="/client/my-fleet/notifications"
                      className="mt-3 inline-block text-xs text-pictus-lime hover:text-pictus-lime600"
                    >
                      {t('recipients.manageDefaults')} →
                    </Link>
                  </div>

                  <div
                    className={`bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5 space-y-4 ${notifActive ? '' : 'opacity-40 pointer-events-none'}`}
                  >
                    <h2 className="font-medium">{t('ev.advanced')}</h2>
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <p className="text-sm text-pictus-white">{t('ev.repeatReminder')}</p>
                        <p className="text-xs text-gray-500">{t('ev.repeatReminderHint')}</p>
                      </div>
                      {repeatOn && (
                        <div className="flex items-center gap-1 text-sm">
                          <span className="text-gray-500">{t('ev.every')}</span>
                          <input
                            type="number"
                            onFocus={selectOnFocus}
                            min={1}
                            className="w-14 bg-pictus-black/40 border border-white/10 rounded-lg px-2 py-1"
                            value={repeatDays}
                            onChange={(e) => {
                              customize()
                              setRepeatDays(e.target.value)
                            }}
                            disabled={!canModify}
                          />
                          <span className="text-gray-500">{t('ev.days')}</span>
                        </div>
                      )}
                      <Toggle
                        on={repeatOn}
                        disabled={!canModify}
                        onClick={() => {
                          customize()
                          setRepeatOn((v) => !v)
                        }}
                      />
                    </div>
                  </div>
                </div>

                {canModify && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      onClick={resetDefaults}
                      disabled={busy}
                      className="px-4 py-3 rounded-xl border border-white/10 text-gray-300 hover:bg-white/5 disabled:opacity-50"
                    >
                      {t('ev.resetDefaults')}
                    </button>
                    <div className="hidden sm:block flex-1" />
                    <button
                      onClick={cancelNotif}
                      disabled={busy}
                      className="px-4 py-3 rounded-xl border border-white/10 text-pictus-white hover:bg-white/5 disabled:opacity-50"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      onClick={saveNotif}
                      disabled={busy}
                      className="bg-pictus-lime text-pictus-black font-semibold px-6 py-3 rounded-xl hover:bg-pictus-lime600 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : t('ev.saveNotif')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {sectionRow(
            'details',
            <ClipboardList className="w-5 h-5" />,
            t('ev.rowDetails'),
            detailsSummary,
          )}
          {section === 'details' && (
            <div className="pt-2 pb-4">
              <div className="bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5 space-y-4">
                <div>
                  <label className={label}>{t('addEvent.name')}</label>
                  <input
                    className={input}
                    value={name}
                    maxLength={120}
                    onChange={(e) => setName(e.target.value)}
                    disabled={!canModify}
                  />
                </div>
                <div>
                  <label className={label}>{t('ev.rowResponsible')}</label>
                  <select
                    className={input}
                    value={responsibleUserId}
                    onChange={(e) => setResponsibleUserId(e.target.value)}
                    disabled={!canModify}
                  >
                    <option value="">—</option>
                    {data.members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={label}>{t('ev.fieldPreferredProvider')}</label>
                    <select
                      className={input}
                      value={preferredProviderId}
                      onChange={(e) => setPreferredProviderId(e.target.value)}
                      disabled={!canModify}
                    >
                      <option value="">—</option>
                      {data.providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={label}>{t('ev.fieldExpectedCostEur')}</label>
                    <input
                      type="number"
                      onFocus={selectOnFocus}
                      className={input}
                      value={expectedCost}
                      onChange={(e) => setExpectedCost(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                </div>
                {isTyres && (
                  <div>
                    <label className={label}>
                      {t('ev.fieldTyreSize')}
                      <span className="ml-1 text-gray-500">({t('common.optional')})</span>
                    </label>
                    <input
                      className={input}
                      placeholder={t('ev.tyreSizePlaceholder')}
                      maxLength={40}
                      value={tyreSize}
                      onChange={(e) => setTyreSize(e.target.value)}
                      disabled={!canModify}
                    />
                  </div>
                )}
                <div>
                  <label className={label}>
                    {t('ev.fieldNotes')}
                    <span className="ml-1 text-gray-500">({t('common.optional')})</span>
                  </label>
                  <textarea
                    className={`${input} min-h-[80px] resize-y`}
                    placeholder={t('ev.notesPlaceholder')}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={!canModify}
                  />
                </div>
                {saveButton}
              </div>
            </div>
          )}

          {sectionRow(
            'history',
            <History className="w-5 h-5" />,
            t('ev.tabHistoria'),
            historySummary,
          )}
          {section === 'history' && (
            <div className="pt-2 pb-4">
              <div className="space-y-3">
                {data.history.length === 0 ? (
                  <div className="p-8 text-center bg-pictus-onyx900 rounded-2xl border border-white/[0.06] text-gray-400">
                    {t('ev.historyEmpty')}
                  </div>
                ) : (
                  data.history.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center gap-3 p-4 bg-pictus-onyx900 rounded-2xl border border-white/[0.06]"
                    >
                      <History className="w-5 h-5 text-gray-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-pictus-white text-sm">
                          {fmt(h.completedAt)}
                          {h.completedMileage
                            ? ` · ${h.completedMileage.toLocaleString(locale)} km`
                            : ''}
                        </p>
                        {h.notes && <p className="text-xs text-gray-500 truncate">{h.notes}</p>}
                      </div>
                      {h.cost != null && h.cost > 0 && (
                        <span className="text-sm text-gray-300 shrink-0">
                          {h.cost} {h.currency ?? '€'}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
