import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@/db/db', () => ({ default: {} }))
vi.mock('@/lib/generateInvoice', () => ({ retryUnsentInvoiceEmails: vi.fn() }))
vi.mock('@/lib/carcare/scheduler', () => ({ planDeliveries: vi.fn(), dispatchDue: vi.fn() }))

const ROUTES = [
  ['notifications/tick', () => import('@/app/api/cron/notifications/tick/route')],
  ['invoice-emails', () => import('@/app/api/cron/invoice-emails/route')],
  ['data-retention', () => import('@/app/api/cron/data-retention/route')],
  ['trial-expiry-reminders', () => import('@/app/api/cron/trial-expiry-reminders/route')],
  ['admin/onboarding-health', () => import('@/app/api/admin/onboarding-health/route')],
] as const

const call = async (
  load: (typeof ROUTES)[number][1],
  init: { token?: string; bearer?: string } = {},
) => {
  const { GET } = await load()
  const url = new URL('http://localhost/api/cron/x')
  if (init.token) url.searchParams.set('token', init.token)
  return GET(
    new Request(url, {
      headers: init.bearer ? { authorization: `Bearer ${init.bearer}` } : {},
    }) as any,
  )
}

beforeEach(() => {
  vi.stubEnv('CRON_TOKEN', '')
  vi.stubEnv('ONBOARDING_HEALTH_TOKEN', '')
})
afterEach(() => vi.unstubAllEnvs())

describe.each(ROUTES)('scheduler endpoint %s', (_name, load) => {
  it('is closed when no token is configured, whatever the caller sends', async () => {
    expect((await call(load)).status).toBe(503)
    expect((await call(load, { bearer: 'undefined' })).status).toBe(503)
  })

  it('rejects a missing or wrong token', async () => {
    vi.stubEnv('CRON_TOKEN', 'right-token')
    vi.stubEnv('ONBOARDING_HEALTH_TOKEN', 'right-token')

    expect((await call(load)).status).toBe(401)
    expect((await call(load, { bearer: 'wrong-token' })).status).toBe(401)
    expect((await call(load, { token: 'wrong-token' })).status).toBe(401)
  })
})
