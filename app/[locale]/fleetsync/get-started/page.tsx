'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useSearchParams, useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import PagesHeader from '@/app/components/PagesHeader'
import Footer from '@/app/components/Footer'
import { EU_DIAL_CODES } from '@/lib/phone'
import CompanyLookupInput from '@/app/components/CompanyLookupInput'
import type { CompanyMatch } from '@/lib/companyLookup'
import {
  CheckCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Building2,
  UserPlus,
  ShieldCheck,
  FileCheck,
  CreditCard,
} from 'lucide-react'

const STEPS = ['organization', 'account', 'verification', 'agreements', 'review'] as const
type Step = (typeof STEPS)[number]

// SMS OTP is attempted for every EU prefix (testing smstools delivery); only the national
// digit-length rule differs for Slovak numbers.

interface FormData {
  // Step 1 - Organization
  organizationName: string
  organizationContact: string
  ico: string
  dic: string
  street: string
  city: string
  postalCode: string
  country: string
  numberOfVehicles: number
  // Step 2 - Account
  firstName: string
  lastName: string
  email: string
  phoneNumber: string
  phonePrefix: string
  password: string
  confirmPassword: string
  // Step 3 - Verification
  emailCode: string
  phoneCode: string
  emailVerified: boolean
  phoneVerified: boolean
  // Step 4 - Agreements
  gdprAccepted: boolean
  termsAccepted: boolean
}

function GetStartedContent() {
  const searchParams = useSearchParams()
  const params = useParams()
  const t = useTranslations('FleetSyncOnboarding')

  const regionName = (code: string) => {
    try {
      return (
        new Intl.DisplayNames([(params?.locale as string) || 'sk'], { type: 'region' }).of(code) ||
        code
      )
    } catch {
      return code
    }
  }

  const tierParam = searchParams.get('tier')?.toUpperCase() || 'FREE'
  const billingParam = searchParams.get('billing') || 'monthly'
  const tier = ['FREE', 'BASIC', 'BUSINESS'].includes(tierParam) ? tierParam : 'FREE'
  const isFree = tier === 'FREE'
  const [billing, setBilling] = useState<'monthly' | 'yearly'>(
    billingParam === 'yearly' ? 'yearly' : 'monthly',
  )

  const [currentStep, setCurrentStep] = useState(0)
  const [verifyPhase, setVerifyPhase] = useState<'email' | 'phone'>('email')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const errorRef = useRef<HTMLDivElement>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [emailCheckLoading, setEmailCheckLoading] = useState(false)
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null)
  const [verificationSent, setVerificationSent] = useState(false)
  const [phoneCodeSentTo, setPhoneCodeSentTo] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
  // Non-SK fallback: SMS OTP may not be deliverable to every country, so after a short wait
  // we silently let a non-Slovak registrant continue without a phone code (never surfaced in UI).
  const [phoneSkipAllowed, setPhoneSkipAllowed] = useState(false)
  const [emailToken, setEmailToken] = useState('')
  const [phoneToken, setPhoneToken] = useState('')
  const PRICING: Record<string, { monthly: number; yearly: number }> = {
    FREE: { monthly: 0, yearly: 0 },
    BASIC: { monthly: 2, yearly: 20 },
    BUSINESS: { monthly: 3, yearly: 30 },
  }

  const [form, setForm] = useState<FormData>({
    organizationName: '',
    organizationContact: '',
    ico: '',
    dic: '',
    street: '',
    city: '',
    postalCode: '',
    country: 'SK',
    numberOfVehicles: tier === 'BUSINESS' ? 4 : 1,
    firstName: '',
    lastName: '',
    email: '',
    phoneNumber: '',
    phonePrefix: '+421',
    password: '',
    confirmPassword: '',
    emailCode: '',
    phoneCode: '',
    emailVerified: false,
    phoneVerified: false,
    gdprAccepted: false,
    termsAccepted: false,
  })

  // Restore form data from sessionStorage (e.g. after Stripe cancel)
  useEffect(() => {
    const saved = sessionStorage.getItem('fleetsync-onboarding-form')
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        setForm(parsed.form)
        setCurrentStep(parsed.step ?? 0)
        setVerificationSent(parsed.verificationSent ?? false)
        if (parsed.billing) setBilling(parsed.billing)
      } catch {}
      sessionStorage.removeItem('fleetsync-onboarding-form')
    }
  }, [])

  // Hardcoded pricing
  const tierPricing = PRICING[tier] ?? PRICING.FREE
  const pricePerVehicle = tierPricing.monthly
  const pricePerVehicleYearly = tierPricing.yearly
  const maxVehicles = tier === 'BASIC' ? 3 : 999
  const totalPrice = isFree
    ? 0
    : billing === 'yearly'
      ? pricePerVehicleYearly * form.numberOfVehicles
      : pricePerVehicle * form.numberOfVehicles

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [resendCooldown])

  // Non-SK phone verification: arm a 60s window after which the registrant may continue
  // without entering an SMS code (covers countries smstools cannot deliver to). SK must verify.
  useEffect(() => {
    const prefix = form.phonePrefix || '+421'
    if (verifyPhase !== 'phone' || prefix === '+421') {
      setPhoneSkipAllowed(false)
      return
    }
    setPhoneSkipAllowed(false)
    const timer = setTimeout(() => setPhoneSkipAllowed(true), 60000)
    return () => clearTimeout(timer)
  }, [verifyPhase, form.phonePrefix])

  // Bring the error banner into view (it sits above the form, out of sight on long steps)
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [error])

  const updateForm = (field: keyof FormData, value: string | number | boolean) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setError('')
  }

  const applyCompany = (company: CompanyMatch) => {
    setForm((prev) => ({
      ...prev,
      organizationName: company.name,
      ico: company.ico,
      dic: '',
      street: company.street || prev.street,
      postalCode: company.postalCode || prev.postalCode,
      city: company.city || prev.city,
    }))
    setError('')
    fetch(`/api/company-lookup?ico=${company.ico}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { dic?: string | null } | null) => {
        const dic = data?.dic
        if (!dic) return
        setForm((prev) => (prev.ico === company.ico && !prev.dic ? { ...prev, dic } : prev))
      })
      .catch(() => {})
  }

  const companyLookupLabels = {
    searching: t('companyLookupSearching'),
    none: t('companyLookupNone'),
    unavailable: t('companyLookupUnavailable'),
    source: t('companyLookupSource'),
    ico: t('ico'),
  }

  const phonePrefix = form.phonePrefix || '+421'
  const isSk = phonePrefix === '+421'
  // SMS OTP is attempted for all EU prefixes so delivery can be tested; the +421-only limit
  // is lifted. The national digit-length rule still differs for Slovak numbers (below).
  const smsEnabled = true
  const fullPhoneNumber = `${phonePrefix}${form.phoneNumber.replace(/\s/g, '')}`

  // Email availability check
  const checkEmail = async (email: string): Promise<boolean | null> => {
    if (!email || !email.includes('@')) {
      setEmailAvailable(null)
      return null
    }
    setEmailCheckLoading(true)
    try {
      const res = await fetch('/api/fleetsync/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = await res.json()
      setEmailAvailable(data.available)
      return data.available as boolean
    } catch {
      setEmailAvailable(null)
      return null
    } finally {
      setEmailCheckLoading(false)
    }
  }

  // Send one verification code: the email one first, the SMS one only after the email has
  // been confirmed (so an early SMS cannot auto-fill the email code field).
  const sendVerificationCode = async (channel: 'email' | 'phone') => {
    setLoading(true)
    try {
      const res = await fetch('/api/fleetsync/send-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          email: form.email,
          phoneNumber: channel === 'phone' ? fullPhoneNumber : undefined,
          firstName: form.firstName,
          locale: window.location.pathname.split('/')[1] || 'sk',
        }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.emailToken) setEmailToken(data.emailToken)
        if (data.phoneToken) setPhoneToken(data.phoneToken)
        if (channel === 'email') setVerificationSent(true)
        else setPhoneCodeSentTo(fullPhoneNumber)
        setResendCooldown(60)
      } else {
        setError(t('verificationSendError'))
      }
    } catch {
      setError(t('verificationSendError'))
    } finally {
      setLoading(false)
    }
  }

  // Verify the email code only (first verification sub-step)
  const verifyEmail = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/fleetsync/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email, emailCode: form.emailCode, emailToken }),
      })
      const data = await res.json()
      if (data.emailVerified) {
        updateForm('emailVerified', true)
        return true
      }
      setError(t('verificationInvalidEmail'))
      return false
    } catch {
      setError(t('verificationError'))
      return false
    } finally {
      setLoading(false)
    }
  }

  // Verify the SMS code only (second verification sub-step, SK only)
  const verifyPhone = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/fleetsync/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email,
          phoneNumber: fullPhoneNumber,
          phoneCode: form.phoneCode,
          phoneToken,
        }),
      })
      const data = await res.json()
      if (data.phoneVerified) {
        updateForm('phoneVerified', true)
        return true
      }
      setError(t('verificationInvalidPhone'))
      return false
    } catch {
      setError(t('verificationError'))
      return false
    } finally {
      setLoading(false)
    }
  }

  // Dev-only skip — jumps from account step directly to agreements (skips verification)
  const skipVerification = () => {
    updateForm('emailVerified', true)
    updateForm('phoneVerified', true)
    setCurrentStep((prev) => Math.min(prev + 2, STEPS.length - 1))
  }

  // Validation per step
  const validateStep = (skipEmailCheck = false): string | null => {
    switch (STEPS[currentStep]) {
      case 'organization':
        if (!form.firstName.trim()) return t('errorFirstName')
        if (!form.lastName.trim()) return t('errorLastName')
        if (!form.street.trim() || !form.city.trim() || !form.postalCode.trim())
          return t('errorAddress')
        if (!form.country.trim()) return t('errorCountry')
        if (!isFree && form.numberOfVehicles < 1) return t('errorVehicles')
        return null
      case 'account': {
        if (!form.email.includes('@')) return t('errorEmail')
        if (!skipEmailCheck && emailAvailable !== true) return t('errorEmailTaken')
        const phoneDigits = form.phoneNumber.replace(/\D/g, '')
        if (!phoneDigits) return t('errorPhone')
        if (isSk ? phoneDigits.length !== 9 : phoneDigits.length < 6 || phoneDigits.length > 12)
          return t('errorPhoneFormat')
        if (form.password.length < 8) return t('errorPasswordLength')
        if (form.password !== form.confirmPassword) return t('errorPasswordMatch')
        return null
      }
      case 'verification':
        if (!form.emailVerified) return t('errorVerification')
        if (!form.phoneVerified && (isSk || !phoneSkipAllowed)) return t('errorVerification')
        return null
      case 'agreements':
        if (!form.gdprAccepted) return t('errorGdpr')
        if (!form.termsAccepted) return t('errorTerms')
        return null
      default:
        return null
    }
  }

  const handleNext = async () => {
    // Force email availability re-check on account step before validating
    let emailChecked = false
    if (STEPS[currentStep] === 'account' && form.email.includes('@')) {
      const available = await checkEmail(form.email)
      if (available !== true) {
        setError(t('errorEmailTaken'))
        return
      }
      emailChecked = true
    }

    // Skip standard validation for verification step — verifyCodes handles it
    if (STEPS[currentStep] !== 'verification') {
      const validationError = validateStep(emailChecked)
      if (validationError) {
        setError(validationError)
        return
      }
    }

    // Auto-generate organizationName from firstName + lastName if left empty
    if (STEPS[currentStep] === 'organization' && !form.organizationName.trim()) {
      const generated = `${form.firstName}${form.lastName}`.replace(/\s/g, '').toUpperCase()
      updateForm('organizationName', generated)
    }

    // Auto-prefill account email from organizationContact if email is still empty
    if (
      STEPS[currentStep] === 'organization' &&
      form.organizationContact.trim() &&
      !form.email.trim()
    ) {
      updateForm('email', form.organizationContact.trim())
    }

    // When leaving the account step: send codes and start at the email phase
    if (STEPS[currentStep] === 'account') {
      setVerifyPhase('email')
      if (!verificationSent) {
        await sendVerificationCode('email')
      }
    }

    // Verification step: one code per phase — email first, then phone (SK only)
    if (STEPS[currentStep] === 'verification') {
      if (verifyPhase === 'email') {
        if (!form.emailVerified) {
          if (!form.emailCode) {
            setError(t('errorVerification'))
            return
          }
          const ok = await verifyEmail()
          if (!ok) return
        }
        if (smsEnabled) {
          setVerifyPhase('phone')
          setError('')
          if (!form.phoneVerified && phoneCodeSentTo !== fullPhoneNumber) {
            await sendVerificationCode('phone')
          }
          return
        }
        // non-SK: no phone verification, fall through to the next step
      } else {
        if (!form.phoneVerified) {
          const canSkip = !isSk && phoneSkipAllowed
          if (!form.phoneCode) {
            // non-SK: after the wait, continue without a code; otherwise require one.
            if (!canSkip) {
              setError(t('errorVerification'))
              return
            }
          } else {
            const ok = await verifyPhone()
            if (!ok) return
          }
        }
      }
    }

    setError('')
    setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1))
  }

  const handleBack = () => {
    setError('')
    if (STEPS[currentStep] === 'verification' && verifyPhase === 'phone') {
      setVerifyPhase('email')
      return
    }
    setCurrentStep((prev) => Math.max(prev - 1, 0))
  }

  const skipVerificationAllowed = process.env.NEXT_PUBLIC_SKIP_VERIFICATION === 'true'

  const handleSkipPayment = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/fleetsync/dev-skip-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: form.organizationName,
          organizationContact: form.organizationContact,
          ico: form.ico,
          dic: form.dic,
          street: form.street,
          city: form.city,
          postalCode: form.postalCode,
          country: form.country,
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          password: form.password,
          phoneNumber: fullPhoneNumber,
          tier,
          billing,
          numberOfVehicles: form.numberOfVehicles,
          locale: window.location.pathname.split('/')[1],
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Dev skip payment failed')
        return
      }
      const locale = window.location.pathname.split('/')[1]
      window.location.href = `/${locale}/fleetsync/get-started/success?tier=${tier}&session_id=${encodeURIComponent(data.sessionId)}`
    } catch {
      setError('Dev skip payment failed')
    } finally {
      setLoading(false)
    }
  }

  // Submit (final step)
  const handleSubmit = async () => {
    setLoading(true)
    setError('')

    try {
      if (isFree) {
        const res = await fetch('/api/fleetsync/onboard-free', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            organizationName: form.organizationName,
            organizationContact: form.organizationContact,
            ico: form.ico,
            dic: form.dic,
            street: form.street,
            city: form.city,
            postalCode: form.postalCode,
            country: form.country,
            firstName: form.firstName,
            lastName: form.lastName,
            email: form.email,
            password: form.password,
            phoneNumber: fullPhoneNumber,
            locale: window.location.pathname.split('/')[1] || 'sk',
          }),
        })
        const data = await res.json()
        if (data.success) {
          sessionStorage.removeItem('fleetsync-onboarding-form')
          window.location.href = `/${window.location.pathname.split('/')[1]}/fleetsync/get-started/success?tier=FREE`
        } else {
          const apiErrors: Record<string, string> = {
            REQUIRED_FIELDS_MISSING: t('errorRequiredFields'),
            PASSWORD_TOO_SHORT: t('errorPasswordTooShort'),
            EMAIL_ALREADY_EXISTS: t('errorEmailExists'),
            EMAIL_NOT_VERIFIED: t('errorVerification'),
            PHONE_NOT_VERIFIED: t('errorVerification'),
          }
          setError(apiErrors[data.error] || t('submitError'))
        }
      } else {
        const res = await fetch('/api/fleetsync/create-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            organizationName: form.organizationName,
            organizationContact: form.organizationContact,
            ico: form.ico,
            dic: form.dic,
            street: form.street,
            city: form.city,
            postalCode: form.postalCode,
            country: form.country,
            tier,
            purchasedVehicles: form.numberOfVehicles,
            billingInterval: billing,
            firstName: form.firstName,
            lastName: form.lastName,
            email: form.email,
            password: form.password,
            phoneNumber: fullPhoneNumber,
            locale: window.location.pathname.split('/')[1],
          }),
        })
        const data = await res.json()
        if (data.checkoutUrl) {
          sessionStorage.setItem(
            'fleetsync-onboarding-form',
            JSON.stringify({
              form,
              step: currentStep,
              verificationSent,
              billing,
            }),
          )
          window.location.href = data.checkoutUrl
        } else if (data.error) {
          const apiErrors: Record<string, string> = {
            REQUIRED_FIELDS_MISSING: t('errorRequiredFields'),
            PASSWORD_TOO_SHORT: t('errorPasswordTooShort'),
            EMAIL_ALREADY_EXISTS: t('errorEmailExists'),
            EMAIL_NOT_VERIFIED: t('errorVerification'),
            PHONE_NOT_VERIFIED: t('errorVerification'),
          }
          setError(apiErrors[data.error] || t('submitError'))
        }
      }
    } catch {
      setError(t('submitError'))
    } finally {
      setLoading(false)
    }
  }

  const stepIcons = [Building2, UserPlus, ShieldCheck, FileCheck, CreditCard]

  const renderStepIndicator = () => (
    <div className="flex items-center justify-center mb-10 gap-1">
      {STEPS.map((step, i) => {
        const Icon = stepIcons[i]
        const isActive = i === currentStep
        const isDone = i < currentStep
        return (
          <div key={step} className="flex items-center">
            <div
              className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-lg transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-pictus-lime to-pictus-lime600 text-pictus-black'
                  : isDone
                    ? 'bg-green-600 text-white'
                    : 'bg-pictus-white/10 text-gray-500'
              }`}
            >
              {isDone ? <CheckCircle className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
            </div>
            {i < STEPS.length - 1 && (
              <div
                className={`w-4 sm:w-8 lg:w-16 h-0.5 ${isDone ? 'bg-green-600' : 'bg-pictus-white/10'}`}
              />
            )}
          </div>
        )
      })}
    </div>
  )

  const inputClass =
    'w-full px-4 py-3 bg-pictus-white/5 border border-pictus-white/10 rounded-lg text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all'
  const labelClass = 'block text-sm font-light text-gray-400 mb-1'

  const renderStep = () => {
    switch (STEPS[currentStep]) {
      // ─── Step 1: Organization ───
      case 'organization':
        return (
          <div className="space-y-6">
            <h2 className="text-2xl font-light text-pictus-white">{t('step1Title')}</h2>
            <p className="text-gray-400 font-light">{t('step1Subtitle')}</p>

            {/* Tier info card */}
            <div className="bg-gradient-to-br from-pictus-onyx900/50 to-pictus-black/80 border border-pictus-lime/30 rounded-xl p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-sm text-gray-400">{t('selectedTier')}</span>
                  <p className="text-xl font-normal text-pictus-lime">{tier}</p>
                </div>
                <div className="text-right">
                  <span className="text-sm text-gray-400">{t('billing')}</span>
                  {isFree ? (
                    <p className="text-lg font-normal text-pictus-white">{t('freeForever')}</p>
                  ) : (
                    <div className="flex gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setBilling('monthly')}
                        className={`px-3 py-1.5 rounded-lg text-sm transition-all ${
                          billing === 'monthly'
                            ? 'bg-pictus-lime text-pictus-black font-normal'
                            : 'bg-pictus-white/10 text-gray-400 hover:bg-pictus-white/20'
                        }`}
                      >
                        {t('monthly')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBilling('yearly')}
                        className={`px-3 py-1.5 rounded-lg text-sm transition-all ${
                          billing === 'yearly'
                            ? 'bg-pictus-lime text-pictus-black font-normal'
                            : 'bg-pictus-white/10 text-gray-400 hover:bg-pictus-white/20'
                        }`}
                      >
                        {t('yearly')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {isFree && (
                <p className="mt-3 text-xs text-yellow-400/80 flex items-start gap-1.5">
                  <span className="flex-shrink-0">⚠</span>
                  {t('freePlanLimit')}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>{t('firstName')} *</label>
                <input
                  type="text"
                  name="given-name"
                  autoComplete="given-name"
                  className={inputClass}
                  value={form.firstName}
                  onChange={(e) => updateForm('firstName', e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass}>{t('lastName')} *</label>
                <input
                  type="text"
                  name="family-name"
                  autoComplete="family-name"
                  className={inputClass}
                  value={form.lastName}
                  onChange={(e) => updateForm('lastName', e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>{t('orgName')}</label>
              <CompanyLookupInput
                kind="name"
                enabled={form.country === 'SK'}
                className={inputClass}
                value={form.organizationName}
                onChange={(value) => updateForm('organizationName', value)}
                onPick={applyCompany}
                placeholder={t('orgNamePlaceholder')}
                maxLength={100}
                labels={companyLookupLabels}
              />
              <p className="text-sm text-gray-500 mt-1 font-light">
                {t('orgNameAutoHint')}
                {form.country === 'SK' && ` ${t('companyLookupHint')}`}
              </p>
            </div>

            <div>
              <label className={labelClass}>{t('orgContact')}</label>
              <input
                type="email"
                className={inputClass}
                value={form.organizationContact}
                onChange={(e) => updateForm('organizationContact', e.target.value)}
                placeholder={t('orgContactPlaceholder')}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>{t('ico')}</label>
                <CompanyLookupInput
                  kind="ico"
                  enabled={form.country === 'SK'}
                  className={inputClass}
                  value={form.ico}
                  onChange={(value) => updateForm('ico', value)}
                  onPick={applyCompany}
                  placeholder={t('icoPlaceholder')}
                  maxLength={20}
                  labels={companyLookupLabels}
                />
              </div>
              <div>
                <label className={labelClass}>{t('dic')}</label>
                <input
                  type="text"
                  className={inputClass}
                  value={form.dic}
                  onChange={(e) => updateForm('dic', e.target.value)}
                  placeholder={t('dicPlaceholder')}
                  maxLength={20}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>{t('street')} *</label>
              <input
                type="text"
                name="street-address"
                autoComplete="street-address"
                className={inputClass}
                value={form.street}
                onChange={(e) => updateForm('street', e.target.value)}
                placeholder={t('streetPlaceholder')}
                maxLength={200}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-1">
                <label className={labelClass}>{t('postalCode')} *</label>
                <input
                  type="text"
                  name="postal-code"
                  autoComplete="postal-code"
                  className={inputClass}
                  value={form.postalCode}
                  onChange={(e) => updateForm('postalCode', e.target.value)}
                  placeholder={t('postalCodePlaceholder')}
                  maxLength={20}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>{t('city')} *</label>
                <input
                  type="text"
                  name="address-level2"
                  autoComplete="address-level2"
                  className={inputClass}
                  value={form.city}
                  onChange={(e) => updateForm('city', e.target.value)}
                  placeholder={t('cityPlaceholder')}
                  maxLength={100}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>{t('country')} *</label>
              <select
                name="country-name"
                autoComplete="country-name"
                className={inputClass}
                value={form.country}
                onChange={(e) => updateForm('country', e.target.value)}
              >
                {[...EU_DIAL_CODES]
                  .sort((a, b) => regionName(a.code).localeCompare(regionName(b.code)))
                  .map((c) => (
                    <option key={c.code} value={c.code} className="bg-pictus-black">
                      {regionName(c.code)}
                    </option>
                  ))}
              </select>
            </div>

            {!isFree && (
              <div>
                <label className={labelClass}>{t('numberOfVehicles')} *</label>
                <input
                  type="number"
                  min={1}
                  max={maxVehicles}
                  className={inputClass}
                  value={form.numberOfVehicles}
                  onChange={(e) =>
                    updateForm(
                      'numberOfVehicles',
                      Math.min(maxVehicles, Math.max(1, parseInt(e.target.value) || 1)),
                    )
                  }
                />
                <p className="text-sm text-gray-400 mt-2 font-light">
                  {t('priceCalculation')}: {form.numberOfVehicles} x €
                  {billing === 'yearly' && pricePerVehicleYearly != null
                    ? pricePerVehicleYearly
                    : pricePerVehicle}
                  /{billing === 'yearly' ? t('year') : t('month')} ={' '}
                  <span className="text-pictus-lime font-normal">
                    €{totalPrice}/{billing === 'yearly' ? t('year') : t('month')}
                  </span>
                </p>
              </div>
            )}
          </div>
        )

      // ─── Step 2: Account ───
      case 'account':
        return (
          <div className="space-y-6">
            <h2 className="text-2xl font-light text-pictus-white">{t('step2Title')}</h2>
            <p className="text-gray-400 font-light">{t('step2Subtitle')}</p>

            <div>
              <label className={labelClass}>{t('email')} *</label>
              <div className="relative">
                <input
                  type="email"
                  className={inputClass}
                  value={form.email}
                  onChange={(e) => {
                    updateForm('email', e.target.value)
                    setEmailAvailable(null)
                  }}
                  onBlur={() => checkEmail(form.email)}
                />
                {emailCheckLoading && (
                  <Loader2 className="absolute right-3 top-3.5 w-5 h-5 animate-spin text-gray-400" />
                )}
                {emailAvailable === true && (
                  <CheckCircle className="absolute right-3 top-3.5 w-5 h-5 text-green-400" />
                )}
                {emailAvailable === false && (
                  <span className="text-red-400 text-sm mt-1 block">{t('emailTaken')}</span>
                )}
              </div>
            </div>

            <div>
              <label className={labelClass}>{t('phoneNumber')} *</label>
              <div className="flex gap-2">
                <select
                  aria-label="Country code"
                  className="px-3 py-3 bg-pictus-white/5 border border-pictus-white/10 rounded-lg text-gray-200 text-sm focus:outline-none focus:border-pictus-lime"
                  value={phonePrefix}
                  onChange={(e) => updateForm('phonePrefix', e.target.value)}
                >
                  {EU_DIAL_CODES.map((p) => (
                    <option key={p.code} value={p.dial} className="bg-pictus-black">
                      {p.dial} ({p.code})
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  className={inputClass}
                  value={form.phoneNumber}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^\d\s]/g, '')
                    updateForm('phoneNumber', val)
                  }}
                  placeholder={isSk ? '9XX XXX XXX' : '123 456 789'}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>{t('password')} *</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  className={inputClass}
                  value={form.password}
                  onChange={(e) => updateForm('password', e.target.value)}
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3.5 text-gray-400 hover:text-pictus-white"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              <p className="text-sm text-gray-500 mt-1 font-light">{t('passwordHint')}</p>
            </div>

            <div>
              <label className={labelClass}>{t('confirmPassword')} *</label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  className={inputClass}
                  value={form.confirmPassword}
                  onChange={(e) => updateForm('confirmPassword', e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-3.5 text-gray-400 hover:text-pictus-white"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>

            {process.env.NEXT_PUBLIC_SKIP_VERIFICATION === 'true' && (
              <button
                type="button"
                onClick={skipVerification}
                className="w-full border border-yellow-500/50 text-yellow-400 py-2 rounded-lg text-sm font-light hover:bg-yellow-500/10 transition-colors mt-2"
              >
                [DEV] Preskočiť overenie
              </button>
            )}
          </div>
        )

      // ─── Step 3: Verification ───
      case 'verification':
        return (
          <div className="space-y-6">
            {verifyPhase === 'email' ? (
              <>
                <h2 className="text-2xl font-light text-pictus-white">{t('verifyEmailTitle')}</h2>
                <p className="text-gray-400 font-light">{t('verifyEmailSubtitle')}</p>

                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 text-sm text-blue-300 font-light">
                  {t('verificationInfoEmailOnly')}
                </div>

                <div>
                  <label className={labelClass}>{t('emailCode')}</label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      className={`${inputClass} tracking-[0.5em] text-center text-lg font-mono`}
                      value={form.emailCode}
                      onChange={(e) =>
                        updateForm('emailCode', e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="000000"
                    />
                  </div>
                  {form.emailVerified && (
                    <p className="text-green-400 text-sm mt-1 flex items-center gap-1 font-light">
                      <CheckCircle className="w-4 h-4" /> {t('emailVerifiedLabel')}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <h2 className="text-2xl font-light text-pictus-white">{t('verifyPhoneTitle')}</h2>
                <p className="text-gray-400 font-light">{t('verifyPhoneSubtitle')}</p>

                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 text-sm text-blue-300 font-light">
                  {t('verificationInfoPhoneOnly')}
                </div>

                <div>
                  <label className={labelClass}>{t('phoneCodeLabel')}</label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      className={`${inputClass} tracking-[0.5em] text-center text-lg font-mono`}
                      value={form.phoneCode}
                      onChange={(e) =>
                        updateForm('phoneCode', e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="000000"
                    />
                  </div>
                  {form.phoneVerified && (
                    <p className="text-green-400 text-sm mt-1 flex items-center gap-1 font-light">
                      <CheckCircle className="w-4 h-4" /> {t('phoneVerifiedLabel')}
                    </p>
                  )}
                </div>
              </>
            )}

            <button
              onClick={() => sendVerificationCode(verifyPhase)}
              disabled={resendCooldown > 0 || loading}
              className="text-pictus-lime hover:text-pictus-lime600 text-sm font-light disabled:text-gray-600 disabled:cursor-not-allowed transition-colors"
            >
              {resendCooldown > 0 ? `${t('resendIn')} ${resendCooldown}s` : t('resendCodes')}
            </button>
          </div>
        )

      // ─── Step 4: Agreements ───
      case 'agreements':
        return (
          <div className="space-y-6">
            <h2 className="text-2xl font-light text-pictus-white">{t('step4Title')}</h2>
            <p className="text-gray-400 font-light">{t('step4Subtitle')}</p>

            <label className="flex items-center gap-3 cursor-pointer group p-4 rounded-xl border border-pictus-white/10 hover:border-pictus-lime/30 transition-colors bg-pictus-white/5">
              <input
                type="checkbox"
                checked={form.gdprAccepted}
                onChange={(e) => updateForm('gdprAccepted', e.target.checked)}
                className="w-5 h-5 rounded border-gray-500 text-pictus-lime focus:ring-pictus-lime bg-pictus-white/5 flex-shrink-0 accent-[#B6E036]"
              />
              <span className="text-gray-300 font-light">
                {t('gdprAgree')}{' '}
                <a
                  href="/gdpr#fleetsync"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-pictus-lime hover:text-pictus-lime600 underline transition-colors"
                >
                  {t('gdprLink')}
                </a>
              </span>
            </label>

            <label className="flex items-center gap-3 cursor-pointer group p-4 rounded-xl border border-pictus-white/10 hover:border-pictus-lime/30 transition-colors bg-pictus-white/5">
              <input
                type="checkbox"
                checked={form.termsAccepted}
                onChange={(e) => updateForm('termsAccepted', e.target.checked)}
                className="w-5 h-5 rounded border-gray-500 text-pictus-lime focus:ring-pictus-lime bg-pictus-white/5 flex-shrink-0 accent-[#B6E036]"
              />
              <span className="text-gray-300 font-light">
                {t('termsAgree')}{' '}
                <a
                  href="/trade-rules#fleetsync"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-pictus-lime hover:text-pictus-lime600 underline transition-colors"
                >
                  {t('termsLink')}
                </a>
              </span>
            </label>

            <p className="text-sm text-gray-400 font-light">{t('newsletterNotice')}</p>
          </div>
        )

      // ─── Step 5: Review ───
      case 'review':
        return (
          <div className="space-y-6">
            <h2 className="text-2xl font-light text-pictus-white">{t('step5Title')}</h2>
            <p className="text-gray-400 font-light">{t('step5Subtitle')}</p>

            {/* Organization Summary */}
            <div className="bg-gradient-to-br from-pictus-onyx900/50 to-pictus-black/80 rounded-xl p-5 space-y-3 border border-pictus-lime/30 backdrop-blur-sm">
              <h3 className="text-lg font-light flex items-center gap-2">
                <Building2 className="w-5 h-5 text-pictus-lime" />
                {t('reviewOrganization')}
              </h3>
              <div className="grid grid-cols-2 gap-3 text-sm font-light">
                <div className="text-gray-400">{t('orgName')}</div>
                <div className="text-pictus-white">{form.organizationName}</div>
                {form.organizationContact && (
                  <>
                    <div className="text-gray-400">{t('orgContact')}</div>
                    <div className="text-pictus-white">{form.organizationContact}</div>
                  </>
                )}
                {form.ico && (
                  <>
                    <div className="text-gray-400">{t('ico')}</div>
                    <div className="text-pictus-white">{form.ico}</div>
                  </>
                )}
                {form.dic && (
                  <>
                    <div className="text-gray-400">{t('dic')}</div>
                    <div className="text-pictus-white">{form.dic}</div>
                  </>
                )}
                <div className="text-gray-400">{t('address')}</div>
                <div className="text-pictus-white">
                  {form.street}, {form.postalCode} {form.city}, {form.country}
                </div>
                <div className="text-gray-400">{t('selectedTier')}</div>
                <div className="text-pictus-lime">{tier}</div>
                <div className="text-gray-400">{t('billing')}</div>
                <div className="text-pictus-white">
                  {isFree ? t('freeForever') : billing === 'yearly' ? t('yearly') : t('monthly')}
                </div>
                {!isFree && (
                  <>
                    <div className="text-gray-400">{t('numberOfVehicles')}</div>
                    <div className="text-pictus-white">{form.numberOfVehicles}</div>
                    <div className="text-gray-400">{t('totalPrice')}</div>
                    <div className="text-pictus-lime font-normal">
                      €{totalPrice}/{billing === 'yearly' ? t('year') : t('month')}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* User Summary */}
            <div className="bg-gradient-to-br from-pictus-onyx900/50 to-pictus-black/80 rounded-xl p-5 space-y-3 border border-pictus-lime/30 backdrop-blur-sm">
              <h3 className="text-lg font-light flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-pictus-lime" />
                {t('reviewAccount')}
              </h3>
              <div className="grid grid-cols-2 gap-3 text-sm font-light">
                <div className="text-gray-400">{t('fullName')}</div>
                <div className="text-pictus-white">
                  {form.firstName} {form.lastName}
                </div>
                <div className="text-gray-400">{t('email')}</div>
                <div className="text-pictus-white">{form.email}</div>
                <div className="text-gray-400">{t('phoneNumber')}</div>
                <div className="text-pictus-white">{fullPhoneNumber}</div>
              </div>
            </div>

            {/* Verification & Agreements */}
            <div className="bg-pictus-white/5 rounded-xl p-5 space-y-2 border border-pictus-white/10">
              <div className="flex items-center gap-2 text-sm font-light">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-pictus-white">{t('emailVerifiedLabel')}</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-light">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-pictus-white">{t('phoneVerifiedLabel')}</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-light">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-pictus-white">{t('gdprAcceptedLabel')}</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-light">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-pictus-white">{t('termsAcceptedLabel')}</span>
              </div>
            </div>
          </div>
        )
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-pictus-black via-pictus-onyx900 to-pictus-black text-pictus-white font-brutal-milk">
      <PagesHeader />
      <div className="app-ui max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Back to pricing */}
        <Link
          href="/fleetsync"
          className="inline-flex items-center gap-2 text-gray-400 hover:text-pictus-lime mb-8 transition-colors font-light"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('backToPricing')}
        </Link>

        <h1 className="text-3xl lg:text-4xl font-light mb-2 text-pictus-white">{t('pageTitle')}</h1>
        <p className="text-gray-400 mb-8 font-light">{t('pageSubtitle')}</p>

        {renderStepIndicator()}

        {/* Error display */}
        {error && (
          <div
            ref={errorRef}
            className="bg-red-500/20 border border-red-500/30 text-red-200 px-4 py-3 rounded-lg mb-6 font-light scroll-mt-24"
          >
            {error}
          </div>
        )}

        {/* Step content */}
        <div className="bg-gradient-to-br from-pictus-onyx900/30 to-pictus-black/50 backdrop-blur-sm rounded-2xl p-6 lg:p-8 border border-pictus-lime/30">
          {renderStep()}
        </div>

        {/* Navigation buttons */}
        <div className="flex justify-between mt-8">
          {currentStep === 0 ? (
            <Link
              href="/fleetsync"
              className="flex items-center gap-2 px-6 py-3 rounded-lg bg-pictus-white/10 text-pictus-white hover:bg-pictus-white/20 transition-all font-light"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('backToPricing')}
            </Link>
          ) : (
            <button
              onClick={handleBack}
              className="flex items-center gap-2 px-6 py-3 rounded-lg bg-pictus-white/10 text-pictus-white hover:bg-pictus-white/20 transition-all font-light"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('back')}
            </button>
          )}

          {currentStep < STEPS.length - 1 ? (
            <button
              onClick={handleNext}
              disabled={loading}
              className="flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-pictus-lime to-pictus-lime600 text-pictus-black font-normal hover:from-pictus-lime400 hover:to-pictus-lime700 transition-all shadow-lg hover:shadow-pictus-lime/50 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {t('next')}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="flex items-center gap-2 px-8 py-3 rounded-lg bg-gradient-to-r from-pictus-lime to-pictus-lime600 text-pictus-black font-normal hover:from-pictus-lime400 hover:to-pictus-lime700 transition-all shadow-lg hover:shadow-pictus-lime/50 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {isFree ? t('createAccount') : t('proceedToPayment')}
            </button>
          )}
          {skipVerificationAllowed && !isFree && currentStep === STEPS.length - 1 && (
            <button
              onClick={handleSkipPayment}
              className="flex items-center gap-2 px-6 py-3 rounded-lg bg-red-600 text-white font-normal hover:bg-red-700 transition-all text-sm"
            >
              DEV: Skip Payment
            </button>
          )}
        </div>
      </div>
      <Footer />
    </div>
  )
}

export default function GetStartedPage() {
  return (
    <Suspense>
      <GetStartedContent />
    </Suspense>
  )
}
