'use client'

import { useEffect, useState } from 'react'
import { DatabaseZap, Loader2 } from 'lucide-react'

interface RunResult {
  id: string
  registration: string
  outcome: string
}

const OUTCOME_LABELS: Record<string, string> = {
  filled: 'Filled',
  nothing_new: 'Nothing new',
  not_found: 'Not in the register',
  several_matches: 'Several matches, owner must pick',
  skipped: 'Skipped (not a Slovak plate)',
}

const STOP_LABELS: Record<string, string> = {
  quota: 'Stopped: the monthly lookup quota is used up.',
  unavailable: 'Stopped: the register did not answer. Try again in a minute.',
  not_configured: 'Stopped: OVERENIE_DIGITAL_API_KEY is missing or was rejected.',
}

export default function VehicleRegisterBackfill() {
  const [remaining, setRemaining] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<RunResult[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/vehicle-register-backfill')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setRemaining(data?.remaining ?? null))
      .catch(() => setRemaining(null))
  }, [])

  const run = async () => {
    setRunning(true)
    setNotice(null)
    try {
      const res = await fetch('/api/admin/vehicle-register-backfill', { method: 'POST' })
      if (!res.ok) throw new Error('failed')
      const data = await res.json()
      setResults((previous) => [...previous, ...data.results])
      setRemaining(data.remaining)
      setNotice(data.stopped ? STOP_LABELS[data.stopped] : null)
    } catch {
      setNotice('The run failed. Nothing more was changed.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Vehicle details from the register</h2>
          <p className="text-sm text-gray-400">
            Looks up vehicles that were never checked, by plate, and fills only their empty fields.
            Each run takes up to 8 vehicles and each lookup counts against the monthly quota.
          </p>
        </div>
        <button
          onClick={run}
          disabled={running || remaining === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-pictus-lime px-4 py-2 text-sm font-semibold text-pictus-black hover:bg-pictus-lime600 disabled:opacity-50"
        >
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <DatabaseZap className="h-4 w-4" />
          )}
          Run next batch
        </button>
      </div>
      <p className="mt-3 text-sm text-gray-300">Vehicles not checked yet: {remaining ?? '—'}</p>
      {notice && <p className="mt-2 text-sm text-amber-300">{notice}</p>}
      {results.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {results.map((result) => (
            <li key={result.id} className="flex justify-between gap-3 border-t border-white/5 pt-1">
              <span className="font-mono">{result.registration}</span>
              <span className="text-gray-300">
                {OUTCOME_LABELS[result.outcome] ?? result.outcome}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
