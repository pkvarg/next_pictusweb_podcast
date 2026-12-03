'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, X, AlertTriangle, Car, Plus } from 'lucide-react'
import { Link } from '@/i18n/routing'
import type { VehicleOption } from './AddExpenseModal'

const DAY_MS = 24 * 60 * 60 * 1000

const input =
  'w-full bg-pictus-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-pictus-white placeholder:text-gray-500 focus:border-pictus-lime/50 focus:outline-none [&::-webkit-calendar-picker-indicator]:opacity-70 [&::-webkit-calendar-picker-indicator]:hover:opacity-100 [&::-webkit-calendar-picker-indicator]:cursor-pointer'
const labelCls = 'block text-sm text-gray-400 mb-1.5'

const CATEGORY_KEYS = [
  'inspection',
  'service',
  'insurance',
  'tyres',
  'vignette',
  'permit',
  'warranty',
  'subscription',
  'other',
]
const RECURRENCE_KEYS = [
  'ONE_TIME',
  'FIXED_INTERVAL',
  'AFTER_COMPLETION',
  'SEASONAL',
  'MILEAGE',
  'DATE_OR_MILEAGE',
]
const RECURRENCE_LABEL_KEY: Record<string, string> = {
  ONE_TIME: 'ev.recOneTime',
  FIXED_INTERVAL: 'ev.recFixedInterval',
  AFTER_COMPLETION: 'ev.recAfterCompletion',
  SEASONAL: 'ev.recSeasonal',
  MILEAGE: 'ev.recMileage',
  DATE_OR_MILEAGE: 'ev.recDateOrMileage',
}

export default function AddEventModal({
  vehicles,
  defaultVehicleId,
  onClose,
  onSaved,
}: {
  vehicles: VehicleOption[]
  defaultVehicleId?: string
  onClose: () => void
  onSaved: () => void
}) {
  const t = useTranslations('CarCare')
  const [vehicleId, setVehicleId] = useState(defaultVehicleId ?? vehicles[0]?.id ?? '')
  const [name, setName] = useState('')
  const [category, setCategory] = useState('service')
  const [recurrenceType, setRecurrenceType] = useState('ONE_TIME')
  const [intervalMonths, setIntervalMonths] = useState('')
  const [intervalKm, setIntervalKm] = useState('')
  const [seasonalMonth, setSeasonalMonth] = useState('')
  const [seasonalDay, setSeasonalDay] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Longest reminder lead among the org's enabled default rules (the earliest reminder).
  const [maxLeadDays, setMaxLeadDays] = useState(14)
  const [ackShort, setAckShort] = useState(false)

  useEffect(() => {
    fetch('/api/carcare/notifications/defaults')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const leads = (d?.rules ?? [])
          .filter((r: { channels?: string[] }) => (r.channels?.length ?? 0) > 0)
          .map((r: { leadDays?: number }) => r.leadDays ?? 0)
        if (leads.length) setMaxLeadDays(Math.max(...leads))
      })
      .catch(() => {})
  }, [])

  const daysUntilDue = dueDate
    ? Math.ceil((new Date(dueDate).getTime() - Date.now()) / DAY_MS)
    : null
  const isShortLead = daysUntilDue !== null && daysUntilDue < maxLeadDays

  // Which recurrence inputs this type needs (mirrors the event edit screen). Without them the
  // scheduler and recurrence engine have nothing to compute from, so the event never recurs.
  const needsMonths = ['FIXED_INTERVAL', 'AFTER_COMPLETION', 'DATE_OR_MILEAGE'].includes(
    recurrenceType,
  )
  const needsKm = ['MILEAGE', 'DATE_OR_MILEAGE'].includes(recurrenceType)
  const needsSeasonal = recurrenceType === 'SEASONAL'
  // MILEAGE recurs on the odometer, not a date; every other type needs a due date for reminders.
  const needsDueDate = recurrenceType !== 'MILEAGE'

  const submit = async () => {
    if (!vehicleId) {
      setError(t('addEvent.vehicleRequired'))
      return
    }
    if (!name.trim() || !category) {
      setError(t('addEvent.nameRequired'))
      return
    }
    if (needsDueDate && !dueDate) {
      setError(t('ev.dueDateRequired'))
      return
    }
    if (needsMonths && !(Number(intervalMonths) >= 1)) {
      setError(t('ev.intervalMonthsRequired'))
      return
    }
    if (needsKm && !(Number(intervalKm) >= 1)) {
      setError(t('ev.intervalKmRequired'))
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
      setError(t('ev.seasonalRequired'))
      return
    }
    // Heads-up: the due date is sooner than the earliest reminder's lead, so reminders
    // can't go out with their usual head start. Require one acknowledgement.
    if (isShortLead && !ackShort) {
      setAckShort(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/carcare/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleId,
          name: name.trim(),
          category,
          kind: 'RECOMMENDED',
          actionType: 'CUSTOM',
          recurrenceType,
          intervalMonths: needsMonths && intervalMonths ? Number(intervalMonths) : null,
          intervalKm: needsKm && intervalKm ? Number(intervalKm) : null,
          seasonalMonth: needsSeasonal && seasonalMonth ? Number(seasonalMonth) : null,
          seasonalDay: needsSeasonal && seasonalDay ? Number(seasonalDay) : null,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        }),
      })
      if (!res.ok) {
        setError(t('addEvent.saveFailed'))
        return
      }
      onSaved()
      onClose()
    } catch {
      setError(t('addEvent.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const single = vehicles.length === 1
  const noVehicles = vehicles.length === 0

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-pictus-onyx900 border border-white/10 rounded-t-2xl sm:rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-pictus-white">{t('addEvent.title')}</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-pictus-white"
            aria-label={t('common.cancel')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {noVehicles ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center text-center gap-3 py-6">
              <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-pictus-lime/10 text-pictus-lime">
                <Car className="w-6 h-6" />
              </span>
              <p className="text-sm text-gray-300 max-w-xs">{t('addEvent.noVehicles')}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-3 rounded-xl border border-white/10 text-pictus-white hover:bg-white/5"
              >
                {t('common.cancel')}
              </button>
              <Link
                href="/client/my-fleet/vehicles/new"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600"
              >
                <Plus className="w-4 h-4" /> {t('dash.addVehicle')}
              </Link>
            </div>
          </div>
        ) : (
          <>
            {!single && (
              <div>
                <label className={labelCls}>{t('addEvent.vehicle')}</label>
                <select
                  className={input}
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                >
                  <option value="">{t('addEvent.pickVehicle')}</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className={labelCls}>{t('addEvent.name')}</label>
              <input
                className={input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('addEvent.namePlaceholder')}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>{t('addEvent.category')}</label>
                <select
                  className={input}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORY_KEYS.map((c) => (
                    <option key={c} value={c}>
                      {t(`cat.${c}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>{t('addEvent.recurrence')}</label>
                <select
                  className={input}
                  value={recurrenceType}
                  onChange={(e) => setRecurrenceType(e.target.value)}
                >
                  {RECURRENCE_KEYS.map((r) => (
                    <option key={r} value={r}>
                      {t(RECURRENCE_LABEL_KEY[r])}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {needsMonths && (
                <div>
                  <label className={labelCls}>{t('ev.fieldIntervalMonths')}</label>
                  <input
                    type="number"
                    min={1}
                    className={input}
                    value={intervalMonths}
                    onChange={(e) => setIntervalMonths(e.target.value.replace(/[^0-9]/g, ''))}
                  />
                </div>
              )}
              {needsKm && (
                <div>
                  <label className={labelCls}>{t('ev.fieldIntervalKm')}</label>
                  <input
                    type="number"
                    min={1}
                    className={input}
                    value={intervalKm}
                    onChange={(e) => setIntervalKm(e.target.value.replace(/[^0-9]/g, ''))}
                  />
                </div>
              )}
              {needsSeasonal && (
                <>
                  <div>
                    <label className={labelCls}>{t('ev.fieldSeasonalMonth')}</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      className={input}
                      value={seasonalMonth}
                      onChange={(e) => setSeasonalMonth(e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>{t('ev.fieldSeasonalDay')}</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      className={input}
                      value={seasonalDay}
                      onChange={(e) => setSeasonalDay(e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </div>
                </>
              )}
              {needsDueDate && (
                <div>
                  <label className={labelCls}>{t('addEvent.dueDate')}</label>
                  <input
                    type="date"
                    className={input}
                    value={dueDate}
                    onChange={(e) => {
                      setDueDate(e.target.value)
                      setAckShort(false)
                    }}
                  />
                </div>
              )}
            </div>

            {isShortLead && ackShort && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-sm text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  {t('addEvent.shortLeadWarning', { days: daysUntilDue ?? 0, lead: maxLeadDays })}
                </p>
              </div>
            )}

            {error && <p className="text-sm text-red-400">{error}</p>}

            <div className="flex gap-2 pt-1">
              <button
                onClick={onClose}
                className="flex-1 px-4 py-3 rounded-xl border border-white/10 text-pictus-white hover:bg-white/5"
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={submit}
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isShortLead && ackShort ? (
                  t('addEvent.saveAnyway')
                ) : (
                  t('common.save')
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
