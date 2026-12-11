'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'
import { Link, useRouter } from '@/i18n/routing'
import { ArrowLeft, Car, Loader2, Check, Upload, X, DatabaseZap } from 'lucide-react'
import { uploadAuthHeaders } from '@/lib/uploadTokenClient'
import type { RegisterVehicle } from '@/lib/carcare/vehicleRegister'
import {
  VEHICLE_EXTRA_FIELD_ORDER,
  VEHICLE_FIELD_UNITS,
  type VehicleExtras,
} from '@/lib/carcare/vehicleFields'
import { registerCandidateLabel } from './VehicleRegisterFill'

const POWERTRAIN_OPTIONS: string[] = [
  'PETROL',
  'DIESEL',
  'MHEV',
  'HEV',
  'PHEV',
  'BEV',
  'LPG',
  'CNG',
  'HYDROGEN',
  'OTHER',
]

const inputClass =
  'w-full bg-pictus-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-pictus-white placeholder:text-gray-500 focus:border-pictus-lime/50 focus:outline-none'
const labelClass = 'block text-sm text-gray-400 mb-1.5'

export default function CarCareAddVehicleView() {
  const t = useTranslations('CarCare')
  const router = useRouter()

  const [registration, setRegistration] = useState('')
  const [nickname, setNickname] = useState('')
  const [make, setMake] = useState('')
  const [model, setModel] = useState('')
  const [powertrain, setPowertrain] = useState('')
  const [year, setYear] = useState('')
  const [country, setCountry] = useState('SK')
  const [vin, setVin] = useState('')
  const [registerData, setRegisterData] = useState<VehicleExtras | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupMessage, setLookupMessage] = useState<string | null>(null)
  const [candidates, setCandidates] = useState<RegisterVehicle[]>([])
  const { data: authSession } = useSession()

  const canLookUp = (country === 'SK' || country === '') && registration.trim().length >= 5

  const applyRegisterVehicle = (found: RegisterVehicle) => {
    const {
      vin: foundVin,
      make: foundMake,
      model: foundModel,
      year: foundYear,
      powertrain: foundPowertrain,
      ...extras
    } = found
    if (foundMake) setMake((current) => current || foundMake)
    if (foundModel) setModel((current) => current || foundModel)
    if (foundVin) setVin((current) => current || foundVin)
    if (foundYear) setYear((current) => current || String(foundYear))
    if (foundPowertrain) setPowertrain((current) => current || foundPowertrain)
    setRegisterData(extras)
    setCandidates([])
    setLookupMessage(null)
  }

  const lookUpPlate = async () => {
    setLookingUp(true)
    setLookupMessage(null)
    setCandidates([])
    try {
      const query = new URLSearchParams({ plate: registration.trim(), country })
      const res = await fetch(`/api/carcare/vehicle-lookup?${query}`)
      const data = res.ok ? await res.json() : { status: 'unavailable' }
      if (data.status === 'ok' && data.vehicles.length === 1) {
        applyRegisterVehicle(data.vehicles[0])
      } else if (data.status === 'ok') {
        setCandidates(data.vehicles)
      } else {
        const known = ['not_found', 'quota', 'unsupported_country']
        setLookupMessage(
          t(`vehicle.register.${known.includes(data.status) ? data.status : 'unavailable'}`),
        )
      }
    } catch {
      setLookupMessage(t('vehicle.register.unavailable'))
    } finally {
      setLookingUp(false)
    }
  }

  const registerSummary = registerData
    ? VEHICLE_EXTRA_FIELD_ORDER.filter((key) => registerData[key] != null)
        .map(
          (key) =>
            `${t(`vehicle.fields.${key}`)}: ${[registerData[key], VEHICLE_FIELD_UNITS[key]].filter(Boolean).join(' ')}`,
        )
        .join(' · ')
    : ''
  const [file, setFile] = useState<File | null>(null)
  const [filePreview, setFilePreview] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (!selected) return
    const lower = selected.name.toLowerCase()
    const looksLikeImage =
      selected.type.startsWith('image/') ||
      selected.type === '' ||
      lower.endsWith('.heic') ||
      lower.endsWith('.heif')
    if (!looksLikeImage) {
      setError(t('onboarding.photoInvalid'))
      return
    }
    setFile(selected)
    setError(null)
    const reader = new FileReader()
    reader.onloadend = () => setFilePreview(reader.result as string)
    reader.readAsDataURL(selected)
  }

  const removeFile = () => {
    setFile(null)
    setFilePreview(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const uploadImage = async (): Promise<string | null> => {
    if (!file) return null
    const org = (authSession?.user as { organization?: string } | undefined)?.organization
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      if (org) fd.append('organization', org)
      const res = await fetch(`${process.env.NEXT_PUBLIC_HONO_API_URL}/api/upload/fleetsync`, {
        method: 'POST',
        body: fd,
        headers: await uploadAuthHeaders('fleetsync'),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.message || t('onboarding.photoFailed'))
      }
      const data = await res.json()
      return data.imageUrl as string
    } catch (err) {
      setError(err instanceof Error ? err.message : t('onboarding.photoFailed'))
      return null
    } finally {
      setUploading(false)
    }
  }

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setError(null)
    if (!registration.trim()) {
      setError(t('onboarding.spzRequired'))
      return
    }
    setSubmitting(true)
    try {
      let imageUrl: string | null = null
      if (file) {
        imageUrl = await uploadImage()
        if (!imageUrl) {
          setSubmitting(false)
          return
        }
      }
      const res = await fetch('/api/carcare/vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          registration: registration.trim(),
          nickname: nickname.trim() || null,
          make: make.trim() || null,
          model: model.trim() || null,
          powertrain: powertrain || null,
          country: country.trim() || null,
          vin: vin.trim() || null,
          year: year ? Number(year) : null,
          image: imageUrl,
          ...(registerData ? { ...registerData, registerChecked: true } : {}),
        }),
      })
      if (!res.ok) {
        setError(t('onboarding.saveFailed'))
        setSubmitting(false)
        return
      }
      const d = await res.json()
      router.push(`/client/my-fleet/vehicles/${d.vehicle.id}`)
    } catch {
      setError(t('onboarding.saveFailed'))
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-pictus-black text-pictus-white font-brutal-milk pb-24">
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-8">
        <Link
          href="/client/my-fleet"
          className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-pictus-white mb-4"
        >
          <ArrowLeft className="w-4 h-4" /> {t('common.back')}
        </Link>

        <header className="flex items-start gap-4 mb-8">
          <div className="w-14 h-14 rounded-2xl bg-pictus-lime/15 flex items-center justify-center shrink-0">
            <Car className="w-7 h-7 text-pictus-lime" />
          </div>
          <div>
            <h1 className="text-3xl font-light">{t('onboarding.title')}</h1>
            <p className="text-gray-400">{t('onboarding.subtitle')}</p>
          </div>
        </header>

        <div className="bg-pictus-onyx900 rounded-2xl border border-white/[0.06] p-5 space-y-5">
          <div>
            <label className={labelClass}>
              {t('vehicle.spzPlate')} <span className="text-pictus-lime">*</span>
            </label>
            <input
              className={inputClass}
              placeholder="BA123CD"
              maxLength={20}
              value={registration}
              onChange={(e) => {
                setRegistration(e.target.value.toUpperCase())
                setRegisterData(null)
                setCandidates([])
                setLookupMessage(null)
              }}
            />
            {canLookUp && (
              <button
                type="button"
                onClick={lookUpPlate}
                disabled={lookingUp}
                className="mt-2 inline-flex items-center gap-1.5 text-sm text-pictus-lime hover:text-pictus-lime600 disabled:opacity-50"
              >
                {lookingUp ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <DatabaseZap className="w-4 h-4" />
                )}
                {t('vehicle.register.load')}
              </button>
            )}
            {lookupMessage && (
              <p role="status" className="mt-2 text-sm text-amber-300/90">
                {lookupMessage}
              </p>
            )}
            {candidates.length > 0 && (
              <div className="mt-2 rounded-xl border border-white/10 bg-pictus-black/40 p-3">
                <p className="mb-2 text-sm text-gray-300">{t('vehicle.register.choose')}</p>
                <div className="space-y-2">
                  {candidates.map((candidate, i) => (
                    <button
                      key={candidate.vin ?? i}
                      type="button"
                      onClick={() => applyRegisterVehicle(candidate)}
                      className="block w-full rounded-lg border border-white/10 px-3 py-2 text-left text-sm text-pictus-white hover:border-pictus-lime/40"
                    >
                      {registerCandidateLabel(candidate)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {registerData && (
              <p role="status" className="mt-2 text-sm text-pictus-lime">
                {t('vehicle.register.loaded')}
                {registerSummary && <span className="text-gray-400"> {registerSummary}</span>}
              </p>
            )}
            {(registerData || candidates.length > 0) && (
              <p className="mt-1 text-xs text-gray-500">{t('vehicle.register.source')}</p>
            )}
          </div>

          <div>
            <label className={labelClass}>{t('onboarding.nickname')}</label>
            <input
              className={inputClass}
              placeholder={t('onboarding.nicknamePlaceholder')}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>{t('onboarding.make')}</label>
              <input
                className={inputClass}
                value={make}
                onChange={(e) => setMake(e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass}>{t('onboarding.model')}</label>
              <input
                className={inputClass}
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>{t('vehicle.powertrain')}</label>
              <select
                className={inputClass}
                value={powertrain}
                onChange={(e) => setPowertrain(e.target.value)}
              >
                <option value="">—</option>
                {POWERTRAIN_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`pt.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>{t('vehicle.year')}</label>
              <input
                className={inputClass}
                type="number"
                inputMode="numeric"
                placeholder="2021"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>{t('vehicle.country')}</label>
              <input
                className={inputClass}
                maxLength={2}
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
              />
            </div>
            <div>
              <label className={labelClass}>VIN</label>
              <input
                className={inputClass}
                maxLength={20}
                value={vin}
                onChange={(e) => setVin(e.target.value.toUpperCase())}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>
              {t('onboarding.photo')} ({t('common.optional')})
            </label>
            {filePreview ? (
              <div className="relative inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={filePreview}
                  alt={t('onboarding.previewAlt')}
                  className="w-40 h-28 rounded-xl object-cover border border-white/10"
                />
                <button
                  type="button"
                  onClick={removeFile}
                  className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-pictus-black border border-white/20 flex items-center justify-center text-gray-300 hover:text-red-400"
                  aria-label={t('onboarding.removePhoto')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 bg-pictus-black/40 border border-dashed border-white/15 rounded-xl px-4 py-5 text-gray-400 hover:border-pictus-lime/40 hover:text-pictus-white"
              >
                <Upload className="w-5 h-5" /> {t('onboarding.uploadPhoto')}
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            onClick={submit}
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 bg-pictus-lime text-pictus-black font-semibold px-4 py-3 rounded-xl hover:bg-pictus-lime600 transition-colors disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <Check className="w-5 h-5" /> {t('onboarding.save')}
              </>
            )}
          </button>
          <p className="text-center text-xs text-gray-500">{t('onboarding.afterHint')}</p>
        </div>
      </div>
    </div>
  )
}
