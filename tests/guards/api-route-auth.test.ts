import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import path from 'path'

// middleware.ts protects pages only, so every /api route has to authenticate itself. These
// checks read the route sources: a new route with no session check fails the build until it
// either gets one or is added to PUBLIC_ROUTES below with the reason it is safe to call
// anonymously.

const API_ROOT = path.resolve(__dirname, '../../app/api')

const SESSION_CHECK =
  /getServerSession\(|resolveCarCareSession\(|isAdminSession\(|assertAdmin\(|resolveUserApiAccess\(|getToken\(/

const PUBLIC_ROUTES: Record<string, string> = {
  'auth/[...nextauth]': 'next-auth itself',
  'auth/check-device-trust': 'login flow, before a session exists',
  'auth/forgot-password': 'password reset request, rate limited',
  'auth/send-2fa': 'login flow, rate limited',
  'auth/trust-device': 'login flow, rate limited',
  'auth/trust-device/read': 'login flow, returns only the caller’s own cookie',
  'auth/verify-2fa': 'login flow, rate limited',
  'auth/verify-reset-token': 'password reset, the token is the secret',
  'user/update-password': 'password reset, the token is the secret',
  'user/check-email': 'always answers ok (no enumeration)',
  'bot-log': 'honeypot report from the public contact form',
  contact: 'public contact form, rate limited',
  'newsletter/unsubscribe': 'signed unsubscribe link',
  'tiers/pricing': 'public price list',
  'storage/[...path]': 'public files, confined to public/storage',
  'carcare/garage/invite-info/[token]': 'invitation lookup, the token is the secret',
  'carcare/garage/register': 'invitation signup, the token is the secret',
  'fleetsync/benefit-activate': 'benefit activation, the token is the secret',
  'fleetsync/check-email': 'signup, rate limited',
  'fleetsync/send-verification': 'signup, rate limited',
  'fleetsync/verify-code': 'signup, rate limited',
  'fleetsync/onboard-free': 'signup, rate limited',
  'fleetsync/create-checkout': 'signup, starts a Stripe checkout',
  'fleetsync/reconcile-onboarding': 'signup, keyed by the Stripe checkout session id',
  'fleetsync/generate-invoice': 'signup, keyed by the Stripe checkout session id',
  'fleetsync/dev-skip-payment': 'development only, closed unless the skip flag is set',
  'webhooks/stripe': 'verified by the Stripe signature',
  'admin/onboarding-health': 'scheduler endpoint, token protected',
  'cron/data-retention': 'scheduler endpoint, token protected',
  'cron/invoice-emails': 'scheduler endpoint, token protected',
  'cron/notifications/tick': 'scheduler endpoint, token protected',
  'cron/trial-expiry-reminders': 'scheduler endpoint, token protected',
}

const MACHINE_CHECK: Record<string, RegExp> = {
  'webhooks/stripe': /constructEvent\(/,
  'admin/onboarding-health': /ONBOARDING_HEALTH_TOKEN/,
  'cron/data-retention': /CRON_TOKEN/,
  'cron/invoice-emails': /CRON_TOKEN/,
  'cron/notifications/tick': /CRON_TOKEN/,
  'cron/trial-expiry-reminders': /CRON_TOKEN/,
}

const findRoutes = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return findRoutes(full)
    return entry.name === 'route.ts' ? [full] : []
  })

const routes = findRoutes(API_ROOT).map((file) => ({
  name: path.relative(API_ROOT, path.dirname(file)).split(path.sep).join('/'),
  source: readFileSync(file, 'utf8'),
}))

const mutatingHandlers = (source: string) =>
  [...source.matchAll(/^export async function (POST|PUT|PATCH|DELETE)\b/gm)].map((match) => {
    const rest = source.slice(match.index! + match[0].length)
    const next = rest.search(/^export /m)
    return { method: match[1], body: next === -1 ? rest : rest.slice(0, next) }
  })

describe('API routes', () => {
  it('finds the route files', () => {
    expect(routes.length).toBeGreaterThan(100)
  })

  it('check the session unless they are listed as public', () => {
    const unprotected = routes
      .filter((route) => !SESSION_CHECK.test(route.source))
      .map((route) => route.name)
      .filter((name) => !(name in PUBLIC_ROUTES))

    expect(unprotected).toEqual([])
  })

  it('listed as public still exist and still have no session check', () => {
    const byName = new Map(routes.map((route) => [route.name, route.source]))
    const stale = Object.keys(PUBLIC_ROUTES).filter(
      (name) => !byName.has(name) || SESSION_CHECK.test(byName.get(name)!),
    )

    expect(stale).toEqual([])
  })

  it('called by schedulers or Stripe verify their token or signature', () => {
    const byName = new Map(routes.map((route) => [route.name, route.source]))
    const unverified = Object.entries(MACHINE_CHECK)
      .filter(([name, check]) => !check.test(byName.get(name) ?? ''))
      .map(([name]) => name)

    expect(unverified).toEqual([])
  })

  it('that change data with the session cookie reject cross-site requests', () => {
    const unguarded = routes
      .filter((route) => SESSION_CHECK.test(route.source))
      .flatMap((route) =>
        mutatingHandlers(route.source)
          .filter((handler) => !handler.body.includes('sameOriginOk('))
          .map((handler) => `${handler.method} ${route.name}`),
      )

    expect(unguarded).toEqual([])
  })
})
