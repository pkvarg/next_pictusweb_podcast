'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { MIN_NAME_QUERY_LENGTH, normalizeIco, type CompanyMatch } from '@/lib/companyLookup'

interface CompanyLookupInputProps {
  kind: 'name' | 'ico'
  value: string
  onChange: (value: string) => void
  onPick: (company: CompanyMatch) => void
  enabled: boolean
  className: string
  placeholder?: string
  maxLength?: number
  labels: {
    searching: string
    none: string
    unavailable: string
    source: string
    ico: string
  }
}

type LookupState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'results'; companies: CompanyMatch[] }
  | { phase: 'unavailable' }

const DEBOUNCE_MS = 500

function lookupQuery(kind: 'name' | 'ico', value: string): string | null {
  const trimmed = value.trim()
  const ico = normalizeIco(trimmed)
  if (ico) return ico
  if (kind === 'ico' || /^[\d\s]+$/.test(trimmed)) return null
  return trimmed.length >= MIN_NAME_QUERY_LENGTH ? trimmed : null
}

export default function CompanyLookupInput({
  kind,
  value,
  onChange,
  onPick,
  enabled,
  className,
  placeholder,
  maxLength,
  labels,
}: CompanyLookupInputProps) {
  const listId = useId()
  const typed = useRef(false)
  const [state, setState] = useState<LookupState>({ phase: 'idle' })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (!enabled || !typed.current) return
    const query = lookupQuery(kind, value)
    if (!query) {
      setState({ phase: 'idle' })
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setState({ phase: 'loading' })
      setOpen(true)
      try {
        const response = await fetch(`/api/company-lookup?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        })
        if (!response.ok) {
          setState({ phase: 'unavailable' })
          return
        }
        const body = (await response.json()) as { companies: CompanyMatch[] }
        setActive(0)
        setState({ phase: 'results', companies: body.companies })
      } catch {
        if (!controller.signal.aborted) setState({ phase: 'unavailable' })
      }
    }, DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, kind, value])

  const companies = state.phase === 'results' ? state.companies : []
  const showPanel = enabled && open && state.phase !== 'idle'

  const pick = (company: CompanyMatch) => {
    typed.current = false
    setOpen(false)
    setState({ phase: 'idle' })
    onPick(company)
  }

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showPanel && companies[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={className}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(e) => {
          typed.current = true
          onChange(e.target.value)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!showPanel) return
          if (e.key === 'Escape') {
            setOpen(false)
          } else if (e.key === 'ArrowDown' && companies.length) {
            e.preventDefault()
            setActive((i) => (i + 1) % companies.length)
          } else if (e.key === 'ArrowUp' && companies.length) {
            e.preventDefault()
            setActive((i) => (i - 1 + companies.length) % companies.length)
          } else if (e.key === 'Enter' && companies[active]) {
            e.preventDefault()
            pick(companies[active])
          }
        }}
      />

      {showPanel && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-pictus-white/15 bg-pictus-onyx900 shadow-xl">
          {state.phase === 'loading' && (
            <p className="flex items-center gap-2 px-4 py-3 text-sm text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              {labels.searching}
            </p>
          )}
          {state.phase === 'unavailable' && (
            <p className="px-4 py-3 text-sm text-amber-300/90">{labels.unavailable}</p>
          )}
          {state.phase === 'results' && companies.length === 0 && (
            <p className="px-4 py-3 text-sm text-gray-400">{labels.none}</p>
          )}
          {companies.length > 0 && (
            <>
              <ul id={listId} role="listbox" className="max-h-72 overflow-y-auto">
                {companies.map((company, i) => (
                  <li
                    key={company.ico}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(company)}
                      className={`block w-full px-4 py-2.5 text-left transition-colors ${
                        i === active ? 'bg-pictus-lime/15' : 'hover:bg-pictus-white/5'
                      }`}
                    >
                      <span className="block text-pictus-white">{company.name}</span>
                      <span className="block text-sm text-gray-400">
                        {[
                          `${labels.ico} ${company.ico}`,
                          [
                            company.street,
                            [company.postalCode, company.city].filter(Boolean).join(' '),
                          ]
                            .filter(Boolean)
                            .join(', '),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="border-t border-pictus-white/10 px-4 py-2 text-xs text-gray-500">
                {labels.source}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
