import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@/db/db', () => ({
  default: {
    invoice: {
      update: vi.fn(),
      findMany: vi.fn(),
    },
  },
}))

import prisma from '@/db/db'
import {
  MAX_INVOICE_EMAIL_ATTEMPTS,
  deliverInvoiceEmail,
  fetchInvoicePdf,
  retryUnsentInvoiceEmails,
} from '@/lib/generateInvoice'

const db = prisma as unknown as {
  invoice: { update: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> }
}

const invoice = {
  id: 'inv1',
  invoiceNumber: 'FS-2612001',
  organizationName: 'Acme',
  street: null,
  city: null,
  postalCode: null,
  country: null,
  ico: null,
  dic: null,
  firstName: 'Jana',
  lastName: 'Nova',
  email: 'billing@example.com',
  tier: 'BUSINESS',
  billing: 'monthly',
  numberOfVehicles: 2,
  pricePerVehicle: 3,
  totalPrice: 6,
  paymentType: 'stripe',
  locale: 'hu',
  sourceRef: null,
  emailSentAt: null,
  emailAttempts: 1,
  emailLastAttemptAt: new Date(),
  emailLastError: null,
  createdAt: new Date('2026-12-03T10:00:00Z'),
  deletedAt: null,
  deletionReason: null,
}

const fetchMock = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('PICTUSWEB_INVOICE_SECRET', 'test-secret')
  vi.stubEnv('NEXT_PUBLIC_HONO_API_URL', 'http://hono.test')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.invoice.update.mockResolvedValue(invoice)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('deliverInvoiceEmail', () => {
  it('sends the shared secret and marks the invoice as sent', async () => {
    fetchMock.mockResolvedValue(new Response(new ArrayBuffer(4), { status: 200 }))

    const result = await deliverInvoiceEmail('inv1')

    expect(result).toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://hono.test/api/pictusweb/client/fleetsync-invoice')
    expect(init.headers['x-invoice-secret']).toBe('test-secret')
    const payload = JSON.parse(init.body)
    expect(payload.sendEmail).toBe(true)
    expect(payload.locale).toBe('hu')
    expect(db.invoice.update.mock.calls[0][0].data.emailAttempts).toEqual({ increment: 1 })
    const sentUpdate = db.invoice.update.mock.calls[1][0].data
    expect(sentUpdate.emailSentAt).toBeInstanceOf(Date)
    expect(sentUpdate.emailLastError).toBeNull()
  })

  it('records the failure when the invoice service rejects the request', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, message: 'Invoice email failed: SMTP down' }), {
        status: 500,
      }),
    )

    const result = await deliverInvoiceEmail('inv1')

    expect(result.ok).toBe(false)
    const failureUpdate = db.invoice.update.mock.calls[1][0].data
    expect(failureUpdate.emailLastError).toContain('500')
    expect(failureUpdate.emailLastError).toContain('SMTP down')
    expect(failureUpdate.emailSentAt).toBeUndefined()
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[INVOICE_EMAIL_FAILED]'))
  })

  it('records the failure when the invoice service is unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED'))

    const result = await deliverInvoiceEmail('inv1')

    expect(result).toEqual({ ok: false, error: 'connect ECONNREFUSED' })
    expect(db.invoice.update.mock.calls[1][0].data.emailLastError).toBe('connect ECONNREFUSED')
  })

  it('fails without calling the invoice service when the secret is not configured', async () => {
    vi.stubEnv('PICTUSWEB_INVOICE_SECRET', '')

    const result = await deliverInvoiceEmail('inv1')

    expect(result.ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('logs that it gave up on the last allowed attempt', async () => {
    db.invoice.update.mockResolvedValue({ ...invoice, emailAttempts: MAX_INVOICE_EMAIL_ATTEMPTS })
    fetchMock.mockRejectedValue(new Error('still down'))

    await deliverInvoiceEmail('inv1')

    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[INVOICE_EMAIL_GAVE_UP]'))
  })
})

describe('fetchInvoicePdf', () => {
  it('asks for the PDF without sending an email', async () => {
    fetchMock.mockResolvedValue(new Response(new ArrayBuffer(4), { status: 200 }))

    await fetchInvoicePdf(invoice)

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).sendEmail).toBe(false)
    expect(db.invoice.update).not.toHaveBeenCalled()
  })

  it('throws when the invoice service rejects the request', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), { status: 401 }),
    )

    await expect(fetchInvoicePdf(invoice)).rejects.toThrow('401')
  })
})

describe('retryUnsentInvoiceEmails', () => {
  it('retries only attempted, unsent, live invoices that have rested', async () => {
    db.invoice.findMany.mockResolvedValue([{ id: 'inv1' }, { id: 'inv2' }])
    fetchMock
      .mockResolvedValueOnce(new Response(new ArrayBuffer(4), { status: 200 }))
      .mockRejectedValueOnce(new Error('still down'))

    const result = await retryUnsentInvoiceEmails()

    expect(result).toEqual({ retried: 2, sent: 1, failed: 1 })
    const where = db.invoice.findMany.mock.calls[0][0].where
    expect(where.deletedAt).toBeNull()
    expect(where.emailSentAt).toBeNull()
    expect(where.emailAttempts).toEqual({ gte: 1, lt: MAX_INVOICE_EMAIL_ATTEMPTS })
    expect(where.emailLastAttemptAt.lt).toBeInstanceOf(Date)
  })
})
