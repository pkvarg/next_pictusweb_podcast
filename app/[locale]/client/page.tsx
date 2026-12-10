'use client'
import { useSession, signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { useParams } from 'next/navigation'
import { Link, useRouter, usePathname } from '@/i18n/routing'
import {
  User,
  FolderOpen,
  UserCheck,
  LogOut,
  ArrowUp,
  Mail,
  Settings,
  Lock,
  Eye,
  EyeOff,
  Check,
  X,
  Car,
  Receipt,
  BookOpen,
  ChevronDown,
} from 'lucide-react'
import { useEffect, useRef, useState, useCallback } from 'react'
import NotificationLimitBanner from '@/app/components/client/NotificationLimitBanner'
import FreeTrialModal from '@/app/components/client/FreeTrialModal'
import FeedbackButton from '@/app/components/client/FeedbackButton'
import ExpiredBanner from '@/app/components/client/ExpiredBanner'
import UpgradeBanner from '@/app/components/client/UpgradeBanner'
import VerifyContactInfo from '@/app/components/client/VerifyContactInfo'

interface TierInfo {
  id: string
  name: string
  usersLimit: number
  vehiclesLimit: number
  notificationsLimit: number
}

interface Organization {
  id: string
  name: string
  tierId: string | null
  tierRelation?: TierInfo
  currentNotificationsCount: number
  effectiveNotificationsLimit: number
  notificationsBlocked: boolean
  freeTrialEndDate: string | null
  freeTrialTierId: string | null
  stripeSubscriptionStatus: string | null
  billingInterval: string | null
  purchasedVehicles: number | null
  bonusBusinessDashboards?: boolean
  manuallyPaid?: boolean
}

const ClientZone = () => {
  const { data: session } = useSession()
  const t = useTranslations('Client')
  const tcc = useTranslations('CarCare')
  const tl = useTranslations('Landing')
  const params = useParams()
  const locale = (params?.locale as string) || 'sk'
  const router = useRouter()
  const pathname = usePathname()
  const [showUpgradeBanner, setShowUpgradeBanner] = useState(false)
  const [upgradedFromTier, setUpgradedFromTier] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      if (params.get('upgraded') === '1') {
        setShowUpgradeBanner(true)
        setUpgradedFromTier(params.get('from') || null)
      }
    }
  }, [])
  const iframe1Ref = useRef<HTMLIFrameElement>(null)
  const iframe2Ref = useRef<HTMLIFrameElement>(null)
  const iframe3Ref = useRef<HTMLIFrameElement>(null)

  // Organization state
  const [organization, setOrganization] = useState<Organization | null>(null)

  // Password change states
  const [showPasswordChange, setShowPasswordChange] = useState(false)
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showOldPassword, setShowOldPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [passwordChangeError, setPasswordChangeError] = useState('')
  const [passwordChangeSuccess, setPasswordChangeSuccess] = useState('')

  // Account profile edit state
  const emptyOrgInfo = {
    name: '',
    mainContact: '',
    ico: '',
    dic: '',
    street: '',
    city: '',
    postalCode: '',
    country: '',
  }
  const [profile, setProfile] = useState({ firstName: '', lastName: '', phoneNumber: '' })
  const [orgInfo, setOrgInfo] = useState(emptyOrgInfo)
  const [canEditOrg, setCanEditOrg] = useState(false)
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [editingProfile, setEditingProfile] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  )

  const fetchProfile = useCallback(async () => {
    try {
      const res = await fetch('/api/client/settings')
      if (!res.ok) return
      const data = await res.json()
      const a = data.account || {}
      setProfile({
        firstName: a.firstName || '',
        lastName: a.lastName || '',
        phoneNumber: a.phoneNumber || '',
      })
      const o = data.organization || {}
      setOrgInfo({
        name: o.name || '',
        mainContact: o.mainContact || '',
        ico: o.ico || '',
        dic: o.dic || '',
        street: o.street || '',
        city: o.city || '',
        postalCode: o.postalCode || '',
        country: o.country || '',
      })
      setCanEditOrg(Boolean(data.canEditOrg))
      setProfileLoaded(true)
    } catch {
      // Leave the session name as the fallback display.
    }
  }, [])

  const handleProfileSave = async () => {
    setSavingProfile(true)
    setProfileMsg(null)
    try {
      const res = await fetch('/api/client/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          canEditOrg ? { account: profile, organization: orgInfo } : { account: profile },
        ),
      })
      if (!res.ok) throw new Error('save failed')
      setEditingProfile(false)
      setProfileMsg({ type: 'success', text: t('profileSaved') })
      setTimeout(() => setProfileMsg(null), 4000)
    } catch {
      setProfileMsg({ type: 'error', text: t('profileError') })
    } finally {
      setSavingProfile(false)
    }
  }

  // Vehicle count management
  const [editingVehicles, setEditingVehicles] = useState(false)
  const [newVehicleCount, setNewVehicleCount] = useState(1)
  const [vehicleUpdateLoading, setVehicleUpdateLoading] = useState(false)
  const [vehicleUpdateMsg, setVehicleUpdateMsg] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Guard: organization deleted
  const isOrgDeleted = (session?.user as any)?.organizationDeleted === true

  // Fetch organization details
  const fetchOrganization = useCallback(async () => {
    // session.user.organization now contains the UUID (after migration)
    const orgId = (session?.user as any)?.organization
    if (!orgId) return

    try {
      const response = await fetch(`/api/organizations?id=${orgId}`)
      if (response.ok) {
        const data = await response.json()
        if (data.organizations && data.organizations.length > 0) {
          setOrganization(data.organizations[0])
        }
      }
    } catch (err) {
      console.error('Error fetching organization:', err)
    }
  }, [session?.user])

  useEffect(() => {
    if (session?.user) {
      fetchOrganization()
      fetchProfile()
    }
  }, [session?.user, fetchOrganization, fetchProfile])

  const handleLogout = () => {
    signOut({ callbackUrl: '/' })
  }

  const handleVehicleUpdate = async () => {
    setVehicleUpdateLoading(true)
    setVehicleUpdateMsg(null)
    try {
      const res = await fetch('/api/organizations/update-vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicleCount: newVehicleCount }),
      })
      const data = await res.json()
      if (!res.ok) {
        setVehicleUpdateMsg({ type: 'error', text: data.error })
        return
      }
      setVehicleUpdateMsg({ type: 'success', text: t('vehicleUpdateSuccess') })
      setEditingVehicles(false)
      fetchOrganization()
    } catch {
      setVehicleUpdateMsg({ type: 'error', text: t('vehicleUpdateError') })
    } finally {
      setVehicleUpdateLoading(false)
    }
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordChangeError('')
    setPasswordChangeSuccess('')

    // Validation
    if (newPassword !== confirmPassword) {
      setPasswordChangeError(t('passwordsMismatch'))
      return
    }

    if (newPassword.length < 8) {
      setPasswordChangeError(t('passwordMinLength'))
      return
    }

    setIsChangingPassword(true)

    try {
      // Session-authenticated change: the server verifies the current password
      // against the logged-in user and sends the confirmation email.
      const changeResponse = await fetch('/api/user/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          currentPassword: oldPassword,
          newPassword: newPassword,
          locale: locale,
        }),
      })

      if (changeResponse.status === 401) {
        setPasswordChangeError(t('oldPasswordWrong'))
        setIsChangingPassword(false)
        return
      }

      if (!changeResponse.ok) {
        setPasswordChangeError(t('passwordChangeError'))
        setIsChangingPassword(false)
        return
      }

      setPasswordChangeSuccess(t('passwordChangeSuccess'))
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      // The new password ends every session opened with the old one, this one included:
      // show the confirmation, then go to the login page instead of failing on the next click.
      setTimeout(() => {
        setShowPasswordChange(false)
        setPasswordChangeSuccess('')
        signOut({ callbackUrl: `/${locale}/auth/login` })
      }, 3000)
    } catch (error) {
      console.error('Password change error:', error)
      setPasswordChangeError(t('passwordChangeError'))
    } finally {
      setIsChangingPassword(false)
    }
  }

  if (isOrgDeleted) {
    return (
      <div className="min-h-screen bg-pictus-black text-pictus-white font-brutal-milk flex items-center justify-center">
        <div className="text-center max-w-lg px-6 bg-pictus-onyx900 border border-white/[0.06] rounded-3xl py-12 sm:py-16 sm:px-10">
          <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-red-500/15 flex items-center justify-center">
            <X className="w-10 h-10 text-red-400" />
          </div>
          <h1 className="text-3xl font-bold mb-4 text-red-400">{t('accessDenied')}</h1>
          <p className="text-lg text-gray-300 mb-6">{t('orgDeactivated')}</p>
          <p className="text-sm text-gray-500 mb-8">
            {t('orgDeactivatedHint')}{' '}
            <a href="mailto:info@pictusweb.sk" className="text-pictus-lime hover:underline">
              info@pictusweb.sk
            </a>
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/client/upgrade"
              className="inline-flex items-center gap-2 px-6 py-3 bg-pictus-lime text-pictus-black font-semibold rounded-full hover:bg-pictus-lime600 transition-all"
            >
              {t('upgradeNow')}
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-6 py-3 bg-white/5 text-pictus-white rounded-full hover:bg-white/10 transition-all"
            >
              <LogOut size={18} />
              {t('logOutButton')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-pictus-black text-pictus-white font-brutal-milk">
      {/* Header */}
      <header className="bg-pictus-onyx900/80 backdrop-blur-xl border-b border-white/[0.06] sticky top-0 z-40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <div className="flex items-center">
              <Link href="/" className="flex items-center space-x-3 text-pictus-white">
                <div className="w-8 h-8 bg-gradient-to-r from-pictus-lime to-pictus-lime600 rounded-xl flex items-center justify-center">
                  <UserCheck size={18} className="text-pictus-black" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold">Pictusweb</h1>
                  <p className="text-lg text-pictus-lime hidden sm:block">FleetSync</p>
                </div>
              </Link>
            </div>

            <div className="flex items-center space-x-2 sm:space-x-4">
              <div className="relative flex items-center shrink-0 sm:hidden">
                <select
                  aria-label={tl('nav.changeLanguage')}
                  value={locale}
                  onChange={(event) =>
                    router.replace(pathname, {
                      locale: event.target.value as 'sk' | 'en' | 'hu' | 'de',
                    })
                  }
                  className="appearance-none rounded-full border border-white/10 bg-pictus-onyx900/80 py-1.5 pl-3 pr-7 text-xs font-medium text-pictus-white cursor-pointer"
                >
                  {(['sk', 'en', 'hu', 'de'] as const).map((loc) => (
                    <option key={loc} value={loc}>
                      {loc.toUpperCase()}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-gray-400"
                />
              </div>
              <div className="hidden sm:flex items-center gap-0.5 shrink-0">
                {(['sk', 'en', 'hu', 'de'] as const).map((loc) => (
                  <button
                    key={loc}
                    onClick={() => router.replace(pathname, { locale: loc })}
                    className={`px-1.5 py-0.5 text-[10px] sm:text-xs sm:px-2 rounded-full transition-all ${
                      locale === loc
                        ? 'bg-pictus-lime text-pictus-black font-semibold'
                        : 'text-gray-400 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {loc.toUpperCase()}
                  </button>
                ))}
              </div>
              {organization?.tierRelation?.name &&
                organization.tierRelation.name !== 'BUSINESS' && (
                  <Link
                    href="/client/upgrade"
                    className="flex items-center gap-1.5 px-3 py-1.5 sm:px-4 text-sm bg-pictus-lime text-pictus-black rounded-full hover:bg-pictus-lime600 transition-all font-semibold shrink-0"
                    title={t('upgrade')}
                  >
                    <ArrowUp size={14} />
                    <span className="hidden sm:inline">{t('upgrade')}</span>
                  </Link>
                )}
              <div className="hidden sm:flex items-center p-2 shrink-0">
                <FeedbackButton />
              </div>
              <Link
                href="/client/settings"
                className="hidden sm:flex items-center text-pictus-white hover:text-pictus-lime transition-colors p-2 rounded-full hover:bg-white/10 shrink-0"
                title={t('settings')}
              >
                <Settings className="h-4 w-4" />
              </Link>
              <div className="hidden sm:flex items-center space-x-2 text-pictus-white">
                <User size={16} className="shrink-0" />
                <span className="text-lg truncate">{session?.user?.name}</span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center text-sm sm:text-lg text-pictus-white hover:text-red-400 transition-colors px-2 sm:px-3 py-2 rounded-full hover:bg-red-500/10 shrink-0"
              >
                <LogOut className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">{t('logOut')}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Expired free trial banner — mirror isExpired(): blocked when trial past and no active sub */}
      {organization?.freeTrialEndDate &&
        new Date(organization.freeTrialEndDate) < new Date() &&
        (!organization.stripeSubscriptionStatus ||
          organization.stripeSubscriptionStatus === 'canceled') && (
          <ExpiredBanner
            tierName={organization.tierRelation?.name || 'BASIC'}
            endDate={organization.freeTrialEndDate}
            manuallyPaid={organization.manuallyPaid}
          />
        )}

      {/* Upgrade success banner */}
      {showUpgradeBanner && organization?.billingInterval && (
        <UpgradeBanner billingInterval={organization.billingInterval} fromTier={upgradedFromTier} />
      )}

      {organization?.tierRelation && (
        <NotificationLimitBanner
          currentCount={organization.currentNotificationsCount}
          limit={organization.effectiveNotificationsLimit}
          tierName={organization.tierRelation.name}
          blocked={organization.notificationsBlocked}
          subscriptionStatus={organization.stripeSubscriptionStatus}
        />
      )}

      {organization?.tierRelation && (
        <FreeTrialModal
          tierName={organization.tierRelation.name}
          blocked={organization.notificationsBlocked}
        />
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Welcome Section */}
        <section className="py-10 sm:py-20">
          <div className="text-center mb-8 sm:mb-16">
            <h1 className="text-4xl sm:text-6xl font-extrabold text-pictus-white mb-4 sm:mb-6 leading-[0.95]">
              {t('welcomeTitle')}
            </h1>
            <p className="text-xl sm:text-3xl text-pictus-lime mb-2 sm:mb-3">
              {session?.user?.name}
            </p>
            {organization?.tierRelation?.name && (
              <p className="text-sm text-gray-400 mb-3 sm:mb-4">{organization.tierRelation.name}</p>
            )}
            <h2 className="text-4xl sm:text-6xl lg:text-7xl font-extrabold leading-[0.95] text-center mb-6 sm:mb-8">
              FleetSync
            </h2>
          </div>
        </section>

        {/* {(session?.user?.organization === 'all' ||
          'cba'.startsWith(session?.user?.organization || '')) && (
          <section id="cba" className="mb-16">
            <div className="text-center mb-8">
              <h2 className="text-4xl font-light text-white mb-4">CBA Dashboard</h2>
            </div>
            <div className="bg-gradient-to-br from-purple-600/20 to-pink-600/20 rounded-3xl p-8 backdrop-blur-sm border border-purple-500/30">
              <iframe
                src={process.env.NEXT_PUBLIC_METABASE_DASHBOARD_URL}
                className="w-full h-svh rounded-2xl border border-purple-500/30 bg-white/10 backdrop-blur-sm overflow-hidden"
              ></iframe>
            </div>
          </section>
        )} */}

        {organization?.name && (
          <section id="fleet-overview" className="mb-16">
            <Link
              href="/client/my-fleet"
              className="group flex items-center gap-4 rounded-3xl p-6 bg-pictus-onyx900 border border-white/[0.06] hover:border-pictus-lime/40 transition-colors"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-pictus-lime/15">
                <Car className="h-6 w-6 text-pictus-lime" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xl font-semibold text-white">FleetSync</p>
                <p className="text-sm text-white/60">{tcc('dash.subtitle')}</p>
              </div>
              <span className="text-2xl text-pictus-lime transition-transform group-hover:translate-x-1">
                →
              </span>
            </Link>

            <Link
              href="/client/my-fleet/get-started"
              className="group mt-4 flex items-center gap-4 rounded-3xl p-6 bg-pictus-onyx900 border border-white/[0.06] hover:border-pictus-lime/40 transition-colors"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-pictus-lime/15">
                <BookOpen className="h-6 w-6 text-pictus-lime" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xl font-semibold text-white">{tcc('getStarted.title')}</p>
                <p className="text-sm text-white/60">{tcc('getStarted.subtitle')}</p>
              </div>
              <span className="text-2xl text-pictus-lime transition-transform group-hover:translate-x-1">
                →
              </span>
            </Link>
          </section>
        )}

        {/* {(session?.user?.organization === 'all' ||
          'demo-pv'.startsWith(session?.user?.organization || '')) && (
          <section id="demo-pv" className="mb-16">
            <div className="text-center mb-8">
              <h2 className="text-6xl font-light text-white mb-4">Demo PV Dashboard</h2>
            </div>
          </section>
        )}

        {(session?.user?.organization === 'all' ||
          'firma1'.startsWith(session?.user?.organization || '')) && (
          <section id="firma1" className="mb-16">
            <div className="text-center mb-8">
              <h2 className="text-6xl font-light text-white mb-4">Firma1 Dashboard</h2>
            </div>
          </section>
        )} */}

        {/* User Info Section */}
        <section className="py-8">
          <div className="bg-pictus-onyx900 rounded-3xl p-6 sm:p-8 border border-white/[0.06]">
            <div className="mb-6 flex items-center justify-between gap-3">
              <h2 className="text-2xl sm:text-3xl font-bold text-pictus-white">
                {t('accountInfo')}
              </h2>
              <div className="sm:hidden">
                <FeedbackButton />
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              {/* User Profile */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <User className="w-5 h-5 text-pictus-lime" />
                    <h3 className="text-xl font-bold text-pictus-white">{t('userProfile')}</h3>
                  </div>
                  {!editingProfile && (
                    <button
                      onClick={() => {
                        setProfileMsg(null)
                        setEditingProfile(true)
                      }}
                      className="flex items-center gap-1.5 text-sm text-pictus-lime hover:text-pictus-lime600 transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                      {t('editProfile')}
                    </button>
                  )}
                </div>

                {!editingProfile ? (
                  <div className="space-y-3">
                    <dl className="divide-y divide-white/[0.06]">
                      <div className="flex items-start justify-between gap-4 py-2.5">
                        <dt className="text-xs uppercase tracking-wide text-gray-500 pt-0.5">
                          {t('nameLabel')}
                        </dt>
                        <dd className="text-pictus-white text-sm font-medium text-right">
                          {profileLoaded
                            ? `${profile.firstName} ${profile.lastName}`.trim() ||
                              session?.user?.name
                            : session?.user?.name}
                        </dd>
                      </div>
                      {profileLoaded && profile.phoneNumber && (
                        <div className="flex items-start justify-between gap-4 py-2.5">
                          <dt className="text-xs uppercase tracking-wide text-gray-500 pt-0.5">
                            {t('phoneLabel')}
                          </dt>
                          <dd className="text-pictus-white text-sm font-medium text-right">
                            {profile.phoneNumber}
                          </dd>
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-4 py-2.5">
                        <dt className="text-xs uppercase tracking-wide text-gray-500 pt-0.5">
                          {t('emailLabel')}
                        </dt>
                        <dd className="text-pictus-white text-sm font-medium text-right break-all">
                          {session?.user?.email}
                        </dd>
                      </div>
                    </dl>
                    {profileMsg && (
                      <div
                        className={`mt-2 px-4 py-2.5 rounded-xl text-sm flex items-center gap-2 ${
                          profileMsg.type === 'success'
                            ? 'bg-green-500/15 border border-green-500/30 text-green-200'
                            : 'bg-red-500/15 border border-red-500/30 text-red-200'
                        }`}
                      >
                        {profileMsg.type === 'success' ? <Check size={16} /> : <X size={16} />}
                        {profileMsg.text}
                      </div>
                    )}
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleProfileSave()
                    }}
                    className="space-y-3"
                  >
                    <div>
                      <label className="text-pictus-white text-sm font-light block mb-1">
                        {t('firstNameLabel')}
                      </label>
                      <input
                        value={profile.firstName}
                        onChange={(e) => setProfile((p) => ({ ...p, firstName: e.target.value }))}
                        className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-pictus-white text-sm font-light block mb-1">
                        {t('lastNameLabel')}
                      </label>
                      <input
                        value={profile.lastName}
                        onChange={(e) => setProfile((p) => ({ ...p, lastName: e.target.value }))}
                        className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-pictus-white text-sm font-light block mb-1">
                        {t('phoneLabel')}
                      </label>
                      <input
                        value={profile.phoneNumber}
                        onChange={(e) => setProfile((p) => ({ ...p, phoneNumber: e.target.value }))}
                        className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-pictus-white text-sm font-light block mb-1">
                        {t('emailLabel')}
                      </label>
                      <p className="text-gray-400 text-base px-1">{session?.user?.email}</p>
                    </div>

                    {canEditOrg && (
                      <div className="border-t border-white/[0.06] pt-4 mt-2 space-y-3">
                        <div className="flex items-center gap-2">
                          <Receipt className="w-4 h-4 text-pictus-lime" />
                          <h4 className="text-base font-bold text-pictus-white">
                            {t('orgSectionTitle')}
                          </h4>
                        </div>
                        <div>
                          <label className="text-pictus-white text-sm font-light block mb-1">
                            {t('orgNameLabel')}
                          </label>
                          <input
                            value={orgInfo.name}
                            onChange={(e) => setOrgInfo((o) => ({ ...o, name: e.target.value }))}
                            className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-pictus-white text-sm font-light block mb-1">
                              {t('icoLabel')}
                            </label>
                            <input
                              value={orgInfo.ico}
                              onChange={(e) => setOrgInfo((o) => ({ ...o, ico: e.target.value }))}
                              className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                            />
                          </div>
                          <div>
                            <label className="text-pictus-white text-sm font-light block mb-1">
                              {t('dicLabel')}
                            </label>
                            <input
                              value={orgInfo.dic}
                              onChange={(e) => setOrgInfo((o) => ({ ...o, dic: e.target.value }))}
                              className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-pictus-white text-sm font-light block mb-1">
                            {t('streetLabel')}
                          </label>
                          <input
                            value={orgInfo.street}
                            onChange={(e) => setOrgInfo((o) => ({ ...o, street: e.target.value }))}
                            className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-pictus-white text-sm font-light block mb-1">
                              {t('zipLabel')}
                            </label>
                            <input
                              value={orgInfo.postalCode}
                              onChange={(e) =>
                                setOrgInfo((o) => ({ ...o, postalCode: e.target.value }))
                              }
                              className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                            />
                          </div>
                          <div>
                            <label className="text-pictus-white text-sm font-light block mb-1">
                              {t('cityLabel')}
                            </label>
                            <input
                              value={orgInfo.city}
                              onChange={(e) => setOrgInfo((o) => ({ ...o, city: e.target.value }))}
                              className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-pictus-white text-sm font-light block mb-1">
                            {t('countryLabel')}
                          </label>
                          <input
                            value={orgInfo.country}
                            onChange={(e) => setOrgInfo((o) => ({ ...o, country: e.target.value }))}
                            className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                          />
                        </div>
                        <div>
                          <label className="text-pictus-white text-sm font-light block mb-1">
                            {t('orgContactLabel')}
                          </label>
                          <input
                            value={orgInfo.mainContact}
                            onChange={(e) =>
                              setOrgInfo((o) => ({ ...o, mainContact: e.target.value }))
                            }
                            className="w-full px-4 py-2.5 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all"
                          />
                        </div>
                      </div>
                    )}

                    {profileMsg?.type === 'error' && (
                      <div className="bg-red-500/15 border border-red-500/30 text-red-200 px-4 py-2.5 rounded-xl text-sm flex items-center gap-2">
                        <X size={16} />
                        {profileMsg.text}
                      </div>
                    )}
                    <div className="flex gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="flex-1 bg-pictus-lime text-pictus-black py-2.5 px-6 rounded-full font-semibold hover:bg-pictus-lime600 focus:outline-none focus:ring-2 focus:ring-pictus-lime transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {savingProfile ? (
                          <div className="w-5 h-5 border-2 border-pictus-black/30 border-t-pictus-black rounded-full animate-spin mx-auto" />
                        ) : (
                          t('saveProfile')
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProfile(false)
                          setProfileMsg(null)
                          fetchProfile()
                        }}
                        className="px-6 py-2.5 bg-white/5 text-pictus-white rounded-full font-semibold hover:bg-white/10 transition-all"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Password Change */}
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <Lock className="w-5 h-5 text-pictus-lime" />
                  <h3 className="text-xl font-bold text-pictus-white">{t('changePassword')}</h3>
                </div>

                {!showPasswordChange ? (
                  <>
                    <p className="text-sm text-gray-400 mb-4">{t('changePasswordHint')}</p>
                    <button
                      onClick={() => setShowPasswordChange(true)}
                      className="bg-pictus-lime text-pictus-black px-6 py-3 rounded-full font-semibold hover:bg-pictus-lime600 transition-all text-sm"
                    >
                      {t('changePasswordButton')}
                    </button>
                  </>
                ) : (
                  <form onSubmit={handlePasswordChange} className="space-y-4 mt-4">
                    {/* Old Password */}
                    <div>
                      <label className="text-pictus-white text-lg font-light block mb-2">
                        {t('oldPassword')}
                      </label>
                      <div className="relative">
                        <input
                          type={showOldPassword ? 'text' : 'password'}
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          required
                          className="w-full px-4 py-3 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all pr-12"
                          placeholder={t('oldPasswordPlaceholder')}
                        />
                        <button
                          type="button"
                          onClick={() => setShowOldPassword(!showOldPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-pictus-white transition-colors"
                        >
                          {showOldPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                        </button>
                      </div>
                    </div>

                    {/* New Password */}
                    <div>
                      <label className="text-pictus-white text-lg font-light block mb-2">
                        {t('newPassword')}
                      </label>
                      <div className="relative">
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                          minLength={8}
                          className="w-full px-4 py-3 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all pr-12"
                          placeholder={t('newPasswordPlaceholder')}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-pictus-white transition-colors"
                        >
                          {showNewPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                        </button>
                      </div>
                    </div>

                    {/* Confirm Password */}
                    <div>
                      <label className="text-pictus-white text-lg font-light block mb-2">
                        {t('confirmNewPassword')}
                      </label>
                      <div className="relative">
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          minLength={8}
                          className="w-full px-4 py-3 bg-black/40 border border-white/10 rounded-xl text-pictus-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-pictus-lime focus:border-transparent transition-all pr-12"
                          placeholder={t('confirmPasswordPlaceholder')}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-pictus-white transition-colors"
                        >
                          {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                        </button>
                      </div>
                    </div>

                    {/* Error Message */}
                    {passwordChangeError && (
                      <div className="bg-red-500/15 border border-red-500/30 text-red-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
                        <X size={16} />
                        {passwordChangeError}
                      </div>
                    )}

                    {/* Success Message */}
                    {passwordChangeSuccess && (
                      <div className="bg-green-500/15 border border-green-500/30 text-green-200 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
                        <Check size={16} />
                        {passwordChangeSuccess}
                      </div>
                    )}

                    {/* Buttons */}
                    <div className="flex gap-3">
                      <button
                        type="submit"
                        disabled={isChangingPassword}
                        className="flex-1 bg-pictus-lime text-pictus-black py-3 px-6 rounded-full font-semibold hover:bg-pictus-lime600 focus:outline-none focus:ring-2 focus:ring-pictus-lime transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isChangingPassword ? (
                          <div className="w-5 h-5 border-2 border-pictus-black/30 border-t-pictus-black rounded-full animate-spin mx-auto" />
                        ) : (
                          t('savePassword')
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPasswordChange(false)
                          setOldPassword('')
                          setNewPassword('')
                          setConfirmPassword('')
                          setPasswordChangeError('')
                          setPasswordChangeSuccess('')
                        }}
                        className="px-6 py-3 bg-white/5 text-pictus-white rounded-full font-semibold hover:bg-white/10 transition-all"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            {/* Subscription & Vehicles */}
            {organization &&
              organization.tierRelation?.name !== 'FREE' &&
              organization.billingInterval && (
                <div className="md:col-span-2 mt-8">
                  <div className="flex items-center gap-2 mb-4">
                    <Car className="w-5 h-5 text-pictus-lime" />
                    <h3 className="text-xl font-bold text-pictus-white">{t('subscriptionInfo')}</h3>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-pictus-white text-sm font-light">
                        {t('currentPlan')}
                      </label>
                      <p className="text-pictus-white text-base">
                        {organization.tierRelation?.name} —{' '}
                        {organization.billingInterval === 'yearly' ? t('yearly') : t('monthly')}
                      </p>
                    </div>
                    <div>
                      <label className="text-pictus-white text-sm font-light">
                        {t('vehicleCountLabel')}
                      </label>
                      {organization.billingInterval === 'yearly' ? (
                        <div>
                          <p className="text-pictus-white text-base">
                            {organization.purchasedVehicles || 1}
                          </p>
                          <p className="text-xs text-gray-500 mt-1">{t('vehicleContactSupport')}</p>
                        </div>
                      ) : editingVehicles ? (
                        <div className="flex items-center gap-2 mt-1">
                          <input
                            type="number"
                            min={1}
                            max={
                              organization.tierRelation?.name === 'BASIC'
                                ? 3
                                : (organization.purchasedVehicles || 1) * 2
                            }
                            value={newVehicleCount}
                            onChange={(e) =>
                              setNewVehicleCount(Math.max(1, parseInt(e.target.value) || 1))
                            }
                            className="w-20 px-3 py-1.5 bg-black/40 border border-white/10 rounded-xl text-white text-sm focus:outline-none focus:ring-2 focus:ring-pictus-lime"
                          />
                          <button
                            onClick={handleVehicleUpdate}
                            disabled={
                              vehicleUpdateLoading ||
                              newVehicleCount === organization.purchasedVehicles
                            }
                            className="px-4 py-1.5 bg-pictus-lime text-pictus-black rounded-full text-sm font-semibold hover:bg-pictus-lime600 transition-all disabled:opacity-50"
                          >
                            {vehicleUpdateLoading ? '...' : t('save')}
                          </button>
                          <button
                            onClick={() => {
                              setEditingVehicles(false)
                              setVehicleUpdateMsg(null)
                            }}
                            className="px-4 py-1.5 bg-white/5 text-white rounded-full text-sm hover:bg-white/10 transition-all"
                          >
                            {t('cancel')}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <p className="text-pictus-white text-base">
                            {organization.purchasedVehicles || 1}
                          </p>
                          <button
                            onClick={() => {
                              setNewVehicleCount(organization.purchasedVehicles || 1)
                              setEditingVehicles(true)
                              setVehicleUpdateMsg(null)
                            }}
                            className="text-pictus-lime text-sm hover:underline"
                          >
                            {t('changeVehicles')}
                          </button>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="text-pictus-white text-sm font-light">
                        {t('nextCycleNote')}
                      </label>
                      <p className="text-xs text-gray-400 mt-1">
                        {organization.billingInterval === 'yearly'
                          ? t('yearlyContactSupport')
                          : t('vehicleNextCycleHint')}
                      </p>
                    </div>
                  </div>
                  {vehicleUpdateMsg && (
                    <div
                      className={`mt-3 px-4 py-2 rounded-xl text-sm flex items-center gap-2 ${vehicleUpdateMsg.type === 'success' ? 'bg-green-500/15 border border-green-500/30 text-green-200' : 'bg-red-500/15 border border-red-500/30 text-red-200'}`}
                    >
                      {vehicleUpdateMsg.type === 'success' ? <Check size={16} /> : <X size={16} />}
                      {vehicleUpdateMsg.text}
                    </div>
                  )}
                </div>
              )}

            {/* Contact Verification */}
            <div className="md:col-span-2 mt-8">
              <VerifyContactInfo />
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

export default ClientZone
