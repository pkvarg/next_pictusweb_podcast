import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/lib/adminGuard', () => ({ isAdminSession: vi.fn() }))
vi.mock('@/lib/sameOrigin', () => ({ sameOriginOk: vi.fn(() => true) }))
vi.mock('@/lib/generateInvoice', () => ({
  createInvoice: vi.fn(),
  deliverInvoiceEmail: vi.fn(),
  fetchInvoicePdf: vi.fn(),
}))
vi.mock('@/db/db', () => ({
  default: {
    invoice: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import prisma from '@/db/db'
import { isAdminSession } from '@/lib/adminGuard'
import { sameOriginOk } from '@/lib/sameOrigin'
import { createInvoice, deliverInvoiceEmail, fetchInvoicePdf } from '@/lib/generateInvoice'
import { GET as listInvoices } from '@/app/api/invoices/route'
import { POST as createInvoiceRoute } from '@/app/api/invoices/create/route'
import { POST as sendInvoice } from '@/app/api/invoices/[id]/send/route'
import { GET as regenerateInvoice } from '@/app/api/invoices/[id]/regenerate/route'
import { DELETE as deleteInvoice } from '@/app/api/invoices/[id]/route'
import { POST as downloadCheckoutInvoice } from '@/app/api/fleetsync/generate-invoice/route'

const admin = vi.mocked(isAdminSession)
const sameOrigin = vi.mocked(sameOriginOk)
const create = vi.mocked(createInvoice)
const deliver = vi.mocked(deliverInvoiceEmail)
const fetchPdf = vi.mocked(fetchInvoicePdf)
const db = prisma as unknown as {
  invoice: {
    findMany: ReturnType<typeof vi.fn>
    findUnique: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
  }
}

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const post = (url: string, body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as any

const validInvoiceBody = {
  organizationName: 'Acme',
  email: 'billing@example.com',
  tier: 'BUSINESS',
  billing: 'monthly',
  numberOfVehicles: 2,
  pricePerVehicle: 3,
  totalPrice: 6,
}

const storedInvoice = { id: 'inv1', invoiceNumber: 'FS-2612001', deletedAt: null }

beforeEach(() => {
  vi.clearAllMocks()
  sameOrigin.mockReturnValue(true)
  db.invoice.findMany.mockResolvedValue([])
  db.invoice.findUnique.mockResolvedValue(storedInvoice)
  create.mockResolvedValue(storedInvoice as any)
  deliver.mockResolvedValue({ ok: true })
  fetchPdf.mockResolvedValue(new ArrayBuffer(4))
})

describe('admin invoice routes without an admin session', () => {
  beforeEach(() => admin.mockResolvedValue(false))

  it('rejects listing invoices', async () => {
    const res = await listInvoices()
    expect(res.status).toBe(403)
    expect(db.invoice.findMany).not.toHaveBeenCalled()
  })

  it('rejects creating an invoice', async () => {
    const res = await createInvoiceRoute(
      post('http://localhost/api/invoices/create', validInvoiceBody),
    )
    expect(res.status).toBe(403)
    expect(create).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it('rejects sending an invoice email', async () => {
    const res = await sendInvoice(
      post('http://localhost/api/invoices/inv1/send', {}),
      params('inv1'),
    )
    expect(res.status).toBe(403)
    expect(deliver).not.toHaveBeenCalled()
  })

  it('rejects downloading an invoice PDF', async () => {
    const res = await regenerateInvoice(
      new Request('http://localhost/api/invoices/inv1/regenerate') as any,
      params('inv1'),
    )
    expect(res.status).toBe(403)
    expect(fetchPdf).not.toHaveBeenCalled()
  })

  it('rejects deleting an invoice', async () => {
    const res = await deleteInvoice(
      new Request('http://localhost/api/invoices/inv1', {
        method: 'DELETE',
        body: JSON.stringify({ reason: 'test' }),
      }) as any,
      params('inv1'),
    )
    expect(res.status).toBe(403)
    expect(db.invoice.update).not.toHaveBeenCalled()
  })
})

describe('admin invoice routes with an admin session', () => {
  beforeEach(() => admin.mockResolvedValue(true))

  it('rejects a cross-site create', async () => {
    sameOrigin.mockReturnValue(false)
    const res = await createInvoiceRoute(
      post('http://localhost/api/invoices/create', validInvoiceBody),
    )
    expect(res.status).toBe(403)
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the invoice and sends the email', async () => {
    const res = await createInvoiceRoute(
      post('http://localhost/api/invoices/create', validInvoiceBody),
    )
    expect(res.status).toBe(200)
    expect(deliver).toHaveBeenCalledWith('inv1')
  })

  it('creates the invoice without emailing when sendEmail is off', async () => {
    const res = await createInvoiceRoute(
      post('http://localhost/api/invoices/create', { ...validInvoiceBody, sendEmail: false }),
    )
    expect(res.status).toBe(200)
    expect(deliver).not.toHaveBeenCalled()
  })

  it('reports a failed email on create instead of claiming success', async () => {
    deliver.mockResolvedValue({ ok: false, error: 'SMTP down' })
    const res = await createInvoiceRoute(
      post('http://localhost/api/invoices/create', validInvoiceBody),
    )
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.error).toContain('SMTP down')
    expect(body.invoiceId).toBe('inv1')
  })

  it('reports a failed email on send', async () => {
    deliver.mockResolvedValue({ ok: false, error: 'SMTP down' })
    const res = await sendInvoice(
      post('http://localhost/api/invoices/inv1/send', {}),
      params('inv1'),
    )
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('SMTP down')
  })
})

describe('POST /api/fleetsync/generate-invoice', () => {
  it('requires a checkout session id', async () => {
    const res = await downloadCheckoutInvoice(
      post('http://localhost/api/fleetsync/generate-invoice', validInvoiceBody),
    )
    expect(res.status).toBe(400)
    expect(create).not.toHaveBeenCalled()
    expect(fetchPdf).not.toHaveBeenCalled()
  })

  it('returns 404 for a session without an invoice and creates nothing', async () => {
    db.invoice.findUnique.mockResolvedValue(null)
    const res = await downloadCheckoutInvoice(
      post('http://localhost/api/fleetsync/generate-invoice', { sessionId: 'cs_unknown' }),
    )
    expect(res.status).toBe(404)
    expect(create).not.toHaveBeenCalled()
    expect(fetchPdf).not.toHaveBeenCalled()
  })

  it('returns the PDF of the invoice created for the session without emailing', async () => {
    const res = await downloadCheckoutInvoice(
      post('http://localhost/api/fleetsync/generate-invoice', { sessionId: 'cs_known' }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(db.invoice.findUnique).toHaveBeenCalledWith({ where: { sourceRef: 'cs_known' } })
    expect(deliver).not.toHaveBeenCalled()
  })
})
