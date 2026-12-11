'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DatabaseZap, Loader2 } from 'lucide-react'
import type { RegisterVehicle } from '@/lib/carcare/vehicleRegister'

type Feedback =
  | { kind: 'message'; tone: 'ok' | 'warn'; text: string }
  | { kind: 'choose'; candidates: RegisterVehicle[] }

export function registerCandidateLabel(candidate: RegisterVehicle): string {
  return [
    [candidate.make, candidate.model].filter(Boolean).join(' '),
    candidate.year,
    candidate.color,
    candidate.vin,
  ]
    .filter(Boolean)
    .join(' · ')
}

export default function VehicleRegisterFill({
  vehicleId,
  onFilled,
}: {
  vehicleId: string
  onFilled: () => void
}) {
  const t = useTranslations('CarCare.vehicle.register')
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const run = async (vin?: string | null) => {
    setLoading(true)
    setFeedback(null)
    try {
      const res = await fetch(`/api/carcare/vehicles/${vehicleId}/register-lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vin ? { vin } : {}),
      })
      const data = res.ok ? await res.json() : { status: 'unavailable' }
      if (data.status === 'choose') {
        setFeedback({ kind: 'choose', candidates: data.candidates })
      } else if (data.status === 'filled') {
        const count = (data.filled as string[]).length
        setFeedback({
          kind: 'message',
          tone: 'ok',
          text: count ? t('filled', { count }) : t('nothingNew'),
        })
        if (count) onFilled()
      } else {
        const known = ['not_found', 'quota', 'unsupported_country']
        const key = known.includes(data.status) ? data.status : 'unavailable'
        setFeedback({ kind: 'message', tone: 'warn', text: t(key) })
      }
    } catch {
      setFeedback({ kind: 'message', tone: 'warn', text: t('unavailable') })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => run()}
        disabled={loading}
        className="inline-flex items-center gap-1.5 text-sm text-pictus-lime hover:text-pictus-lime600 disabled:opacity-50"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <DatabaseZap className="w-4 h-4" />
        )}
        {t('fill')}
      </button>

      {feedback?.kind === 'message' && (
        <p
          role="status"
          className={`mt-2 text-sm ${feedback.tone === 'ok' ? 'text-pictus-lime' : 'text-amber-300/90'}`}
        >
          {feedback.text}
        </p>
      )}

      {feedback?.kind === 'choose' && (
        <div className="mt-2 rounded-xl border border-white/10 bg-pictus-black/40 p-3">
          <p className="mb-2 text-sm text-gray-300">{t('choose')}</p>
          <div className="space-y-2">
            {feedback.candidates.map((candidate, i) => (
              <button
                key={candidate.vin ?? i}
                type="button"
                disabled={!candidate.vin || loading}
                onClick={() => run(candidate.vin)}
                className="block w-full rounded-lg border border-white/10 px-3 py-2 text-left text-sm text-pictus-white hover:border-pictus-lime/40 disabled:opacity-50"
              >
                {registerCandidateLabel(candidate)}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="mt-1 text-xs text-gray-500">{t('source')}</p>
    </div>
  )
}
