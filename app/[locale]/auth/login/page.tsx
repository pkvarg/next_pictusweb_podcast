'use client'
import { signIn, useSession } from 'next-auth/react'
import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { LogIn, ShieldCheck, Eye, EyeOff } from 'lucide-react'
import PictusPagesHeader from '@/app/components/home/pictus/PictusPagesHeader'
import PictusFooter from '@/app/components/home/pictus/PictusFooter'
import { Link } from '@/i18n/routing'

type Step = 'credentials' | '2fa'

function targetFor(role?: string, product?: string) {
  return role === 'admin' ? 'admin' : product === 'PICDOCS' ? 'picdocs/app' : 'client'
}

function destinationFor(locale: string, role?: string, product?: string): string {
  if (typeof window !== 'undefined') {
    const cb = new URLSearchParams(window.location.search).get('callbackUrl')
    if (cb && cb.startsWith('/') && !cb.startsWith('//')) {
      return /^\/(en|sk|hu|de)(\/|$)/.test(cb) ? cb : `/${locale}${cb}`
    }
  }
  return `/${locale}/${targetFor(role, product)}`
}

export default function LoginPage() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState<Step>('credentials')
  const [twoFaCode, setTwoFaCode] = useState('')
  const [verificationToken, setVerificationToken] = useState('')
  const [trustDevice, setTrustDevice] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)

  const pathname = usePathname()
  const t = useTranslations('Auth')
  const { data: session } = useSession()

  const locale = pathname.match(/^\/(en|sk|hu|de)/)?.[1] || 'sk'

  useEffect(() => {
    if (session?.user && !signingIn) {
      window.location.href = destinationFor(
        locale,
        session.user.role,
        (session.user as any).product,
      )
    }
  }, [session, locale, signingIn])

  // The server decides everything: it opens a session only when the password is right and
  // the second factor (an emailed code or a device trusted earlier) has been checked. When a
  // code is needed, the sign-in fails with "2FA_REQUIRED:<token>" and no session exists yet.
  const attemptSignIn = (code?: string) =>
    signIn('credentials', {
      username,
      password,
      locale,
      ...(code ? { code, verificationToken } : {}),
      redirect: false,
    })

  const goToApp = async () => {
    const sessionRes = await fetch('/api/auth/session')
    const sessionData = await sessionRes.json()
    window.location.href = destinationFor(
      locale,
      sessionData?.user?.role || 'client',
      sessionData?.user?.product,
    )
  }

  const secondFactorError = (code?: string | null) => {
    if (code === '2FA_INVALID') return t('twoFaInvalidCode')
    if (code === '2FA_TOO_MANY' || code === '2FA_RATE_LIMITED') return t('twoFaTooManyAttempts')
    return t('loginError')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')

    try {
      const result = await attemptSignIn()

      if (result?.error?.startsWith('2FA_REQUIRED:')) {
        setVerificationToken(result.error.slice('2FA_REQUIRED:'.length))
        setTwoFaCode('')
        setStep('2fa')
        return
      }
      if (result?.error?.startsWith('2FA_')) {
        setError(secondFactorError(result.error))
        return
      }
      if (result?.error || !result?.ok) {
        setError(t('invalidCredentials'))
        return
      }

      setSigningIn(true)
      await goToApp()
    } catch {
      setError(t('loginError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')

    try {
      setSigningIn(true)
      const result = await attemptSignIn(twoFaCode)

      if (result?.error || !result?.ok) {
        setSigningIn(false)
        setError(
          result?.error?.startsWith('2FA_')
            ? secondFactorError(result.error)
            : t('invalidCredentials'),
        )
        return
      }

      if (trustDevice) {
        await fetch('/api/auth/trust-device', { method: 'POST' }).catch(() => undefined)
      }

      await goToApp()
    } catch {
      setSigningIn(false)
      setError(t('loginError'))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  const handleResend2FA = async () => {
    setResending(true)
    setError('')
    try {
      const result = await attemptSignIn()
      if (result?.error?.startsWith('2FA_REQUIRED:')) {
        setVerificationToken(result.error.slice('2FA_REQUIRED:'.length))
        setTwoFaCode('')
        setResendCooldown(60)
      } else {
        setError(secondFactorError(result?.error))
      }
    } catch {
      setError(t('loginError'))
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="pl" data-locale={locale}>
      <PictusPagesHeader />
      <main className="section-shell auth-shell">
        <div className="auth-col">
          {step === 'credentials' && (
            <div className="auth-head">
              <h1>{t('signIn')}</h1>
              <p>{t('loginSubtitle')}</p>
            </div>
          )}

          <div className="auth-card">
            {/* Step 1: Credentials */}
            {step === 'credentials' && (
              <form onSubmit={handleSubmit} className="auth-form">
                <div className="auth-field">
                  <label htmlFor="username">{t('username')}</label>
                  <input
                    id="username"
                    type="text"
                    className="auth-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    placeholder={t('usernamePlaceholder')}
                  />
                </div>

                <div className="auth-field">
                  <div className="auth-field-head">
                    <label htmlFor="password">{t('password')}</label>
                    <Link href="/auth/forgot-password" className="auth-link">
                      {t('forgotPassword')}
                    </Link>
                  </div>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      className="auth-input pr-11"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder={t('passwordPlaceholder')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-3 flex items-center text-gray-400 transition-colors hover:text-pictus-white"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>

                {error && <div className="auth-alert is-error">{error}</div>}

                <button type="submit" disabled={isLoading} className="button button-primary">
                  {isLoading ? (
                    <span className="auth-spinner" />
                  ) : (
                    <>
                      <LogIn className="h-4 w-4" />
                      {t('signIn')}
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Step 2: 2FA */}
            {step === '2fa' && (
              <form onSubmit={handleVerify2FA} className="auth-form">
                <div className="auth-head" style={{ marginBottom: 0 }}>
                  <span className="auth-icon">
                    <ShieldCheck size={30} />
                  </span>
                  <h1 style={{ fontSize: '1.6rem' }}>{t('twoFaTitle')}</h1>
                  <p>{t('twoFaDescription')}</p>
                </div>

                <div className="auth-field">
                  <label htmlFor="twoFaCode">{t('twoFaCodeLabel')}</label>
                  <input
                    id="twoFaCode"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className="auth-input auth-code"
                    value={twoFaCode}
                    onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, ''))}
                    required
                    placeholder="000000"
                    autoFocus
                  />
                </div>

                <label className="auth-checkbox">
                  <input
                    type="checkbox"
                    checked={trustDevice}
                    onChange={(e) => setTrustDevice(e.target.checked)}
                  />
                  <span>{t('twoFaTrustDevice')}</span>
                </label>

                <div style={{ textAlign: 'center' }}>
                  <button
                    type="button"
                    onClick={handleResend2FA}
                    disabled={resending || resendCooldown > 0}
                    className="auth-link"
                    style={{ background: 'transparent', border: 0, cursor: 'pointer' }}
                  >
                    {resending
                      ? t('twoFaResending')
                      : resendCooldown > 0
                        ? t('twoFaResendCountdown', { seconds: resendCooldown })
                        : t('twoFaResend')}
                  </button>
                </div>

                {error && <div className="auth-alert is-error">{error}</div>}

                <button
                  type="submit"
                  disabled={isLoading || twoFaCode.length !== 6}
                  className="button button-primary"
                >
                  {isLoading ? (
                    <span className="auth-spinner" />
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" />
                      {t('twoFaConfirm')}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep('credentials')
                    setTwoFaCode('')
                    setError('')
                  }}
                  className="auth-note"
                  style={{ background: 'transparent', border: 0, cursor: 'pointer' }}
                >
                  {t('twoFaBackToLogin')}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
      <PictusFooter homeBase={`/${locale}`} />
    </div>
  )
}
