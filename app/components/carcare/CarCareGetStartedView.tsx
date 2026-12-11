'use client'

import type { ReactNode } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  ArrowLeft,
  Settings,
  Users,
  BellRing,
  Clock,
  Smartphone,
  Car,
  ListChecks,
  Send,
  Info,
} from 'lucide-react'

// Bold chunks for next-intl rich text ( <b>…</b> in the messages ).
const B = { b: (chunks: ReactNode) => <strong>{chunks}</strong> }

function Shot({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className="mt-4 mx-auto block w-full max-w-sm rounded-xl border border-white/10"
    />
  )
}

function Card({
  badge,
  label,
  title,
  children,
  img,
  alt,
}: {
  badge: ReactNode
  label?: string
  title: string
  children: ReactNode
  img: string
  alt: string
}) {
  return (
    <div className="rounded-2xl bg-white/5 border border-white/10 p-5">
      <div className="flex items-center gap-3 mb-3">
        {badge}
        <div>
          {label && <div className="text-xs text-pictus-lime font-medium">{label}</div>}
          <h3 className="text-lg font-medium leading-tight">{title}</h3>
        </div>
      </div>
      <div className="text-sm text-gray-300 leading-relaxed space-y-2">{children}</div>
      <Shot src={img} alt={alt} />
    </div>
  )
}

function IconBadge({ children }: { children: ReactNode }) {
  return (
    <div className="w-9 h-9 rounded-xl bg-pictus-lime/15 text-pictus-lime flex items-center justify-center shrink-0">
      {children}
    </div>
  )
}

function NumberBadge({ n }: { n: number }) {
  return (
    <div className="w-9 h-9 rounded-full bg-pictus-lime text-pictus-black font-bold flex items-center justify-center shrink-0">
      {n}
    </div>
  )
}

function PartTitle({ children }: { children: ReactNode }) {
  return <h2 className="pt-3 text-xl font-medium">{children}</h2>
}

export default function CarCareGetStartedView() {
  const t = useTranslations('CarCare')
  const g = (k: string) => t(`getStarted.${k}`)
  const gr = (k: string) => t.rich(`getStarted.${k}`, B)
  const locale = useLocale()
  const loc = ['sk', 'en', 'hu', 'de'].includes(locale) ? locale : 'sk'
  const img = (name: string) => `/carcare/guide/${loc}/${name}.png`
  const step = (n: number) => `${g('krok')} ${n}`

  return (
    <div className="min-h-screen bg-pictus-black text-pictus-white font-brutal-milk pb-24">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8 space-y-5">
        <Link
          href="/client/my-fleet/notifications"
          className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-pictus-white"
        >
          <ArrowLeft className="w-4 h-4" /> {g('back')}
        </Link>

        <header className="space-y-2">
          <h1 className="text-3xl font-light">{g('title')}</h1>
          <p className="text-gray-400">{g('subtitle')}</p>
        </header>

        <div className="flex items-start gap-2 rounded-2xl bg-pictus-lime/5 border border-pictus-lime/20 p-4 text-sm text-gray-300">
          <Info className="w-4 h-4 text-pictus-lime shrink-0 mt-0.5" />
          <p>{gr('intro')}</p>
        </div>

        <PartTitle>{g('partSettings')}</PartTitle>

        <Card
          badge={
            <IconBadge>
              <BellRing className="w-5 h-5" />
            </IconBadge>
          }
          label={step(1)}
          title={g('s1.title')}
          img={img('settings-reminders')}
          alt={g('s1.shot')}
        >
          <p>{gr('s1.body')}</p>
          <p className="text-gray-400">{g('s1.note')}</p>
        </Card>

        <Card
          badge={
            <IconBadge>
              <Send className="w-5 h-5" />
            </IconBadge>
          }
          label={step(2)}
          title={g('s2.title')}
          img={img('settings-channels')}
          alt={g('s2.shot')}
        >
          <p>{gr('s2.body')}</p>
          <p className="text-gray-400">{g('s2.note')}</p>
        </Card>

        <Card
          badge={
            <IconBadge>
              <Users className="w-5 h-5" />
            </IconBadge>
          }
          label={step(3)}
          title={g('s3.title')}
          img={img('settings-recipients')}
          alt={g('s3.shot')}
        >
          <p>{gr('s3.body')}</p>
        </Card>

        <Card
          badge={
            <IconBadge>
              <Clock className="w-5 h-5" />
            </IconBadge>
          }
          label={step(4)}
          title={g('s4.title')}
          img={img('settings-advanced')}
          alt={g('s4.shot')}
        >
          <p>{gr('s4.body')}</p>
        </Card>

        <Card
          badge={
            <IconBadge>
              <Smartphone className="w-5 h-5" />
            </IconBadge>
          }
          label={step(5)}
          title={g('s5.title')}
          img={img('settings-push')}
          alt={g('s5.shot')}
        >
          <p>{gr('s5.body')}</p>
        </Card>

        <div className="rounded-2xl bg-pictus-lime/10 border border-pictus-lime/25 p-4 text-sm text-gray-200">
          {gr('bannerSettings')}
        </div>

        <PartTitle>{g('partVehicle')}</PartTitle>

        <Card
          badge={
            <IconBadge>
              <Car className="w-5 h-5" />
            </IconBadge>
          }
          label={step(6)}
          title={g('s6.title')}
          img={img('vehicle-add')}
          alt={g('s6.shot')}
        >
          <p>{gr('s6.body')}</p>
          <p className="text-gray-400">{g('s6.note')}</p>
        </Card>

        <Card
          badge={
            <IconBadge>
              <ListChecks className="w-5 h-5" />
            </IconBadge>
          }
          label={step(7)}
          title={g('s7.title')}
          img={img('vehicle-track')}
          alt={g('s7.shot')}
        >
          <p>{gr('s7.body')}</p>
          <p>{gr('s7.body2')}</p>
        </Card>

        <PartTitle>{g('eventTitle')}</PartTitle>
        <p className="text-sm text-gray-300 leading-relaxed">{gr('eventIntro')}</p>

        <Card
          badge={<NumberBadge n={1} />}
          title={g('e1.title')}
          img={img('event-step1')}
          alt={g('e1.shot')}
        >
          <p>{gr('e1.body')}</p>
        </Card>

        <Card
          badge={<NumberBadge n={2} />}
          title={g('e2.title')}
          img={img('event-step2')}
          alt={g('e2.shot')}
        >
          <p>{gr('e2.body')}</p>
          <p>{gr('e2.body2')}</p>
        </Card>

        <Card
          badge={<NumberBadge n={3} />}
          title={g('e3.title')}
          img={img('event-step3')}
          alt={g('e3.shot')}
        >
          <p>{gr('e3.body')}</p>
        </Card>

        <div className="flex items-start gap-2 rounded-2xl bg-pictus-lime/5 border border-pictus-lime/20 p-4 text-sm text-gray-300">
          <Info className="w-4 h-4 text-pictus-lime shrink-0 mt-0.5" />
          <p>{gr('eventNote')}</p>
        </div>

        <PartTitle>{g('faqTitle')}</PartTitle>
        <div className="rounded-2xl bg-white/5 border border-white/10 p-5 space-y-4 text-sm">
          {['f1', 'f2', 'f3'].map((key) => (
            <div key={key}>
              <h3 className="font-medium text-pictus-white">{g(`${key}.q`)}</h3>
              <p className="mt-1 text-gray-300 leading-relaxed">{gr(`${key}.a`)}</p>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-white/5 border border-white/10 p-5 text-sm text-gray-300">
          <h2 className="text-base font-medium text-pictus-white mb-1">{g('doneTitle')}</h2>
          <p>{g('doneBody')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/client/my-fleet/notifications"
              className="inline-flex items-center gap-2 bg-white/5 border border-white/10 text-pictus-white text-sm font-medium px-4 py-2 rounded-full hover:bg-white/10"
            >
              <Settings className="w-4 h-4" /> {g('toSettings')}
            </Link>
            <Link
              href="/client/my-fleet"
              className="inline-flex items-center gap-2 bg-pictus-lime text-pictus-black text-sm font-semibold px-4 py-2 rounded-full hover:bg-pictus-lime600"
            >
              <Car className="w-4 h-4" /> {g('toHome')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
