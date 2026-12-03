import { Invoice, Prisma } from '@prisma/client'
import prisma from '@/db/db'

const INVOICE_NUMBER_LOCK_KEY = 4620261203
const HONO_TIMEOUT_MS = 60_000
const IMMEDIATE_RETRY_DELAYS_MS = [5_000, 30_000]
const SCHEDULED_RETRY_MIN_AGE_MS = 10 * 60 * 1000
const SCHEDULED_RETRY_BATCH = 20

export const MAX_INVOICE_EMAIL_ATTEMPTS = 8

export interface InvoiceData {
  organizationName: string
  street?: string | null
  city?: string | null
  postalCode?: string | null
  country?: string | null
  ico?: string | null
  dic?: string | null
  firstName?: string | null
  lastName?: string | null
  email: string
  tier: string
  billing: string
  numberOfVehicles: number
  pricePerVehicle: number
  totalPrice: number
  paymentType?: string
  locale?: string
  sourceRef?: string | null
}

export type InvoiceEmailResult = { ok: true } | { ok: false; error: string }

async function nextInvoiceNumber(tx: Prisma.TransactionClient): Promise<string> {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const yearStart = new Date(now.getFullYear(), 0, 1)
  const yearEnd = new Date(now.getFullYear() + 1, 0, 1)

  const existing = await tx.invoice.findMany({
    where: {
      createdAt: { gte: yearStart, lt: yearEnd },
      deletedAt: null,
    },
    select: { invoiceNumber: true },
  })

  const used = new Set(
    existing.map((i) => parseInt(i.invoiceNumber.slice(7), 10)).filter((n) => !Number.isNaN(n)),
  )

  let seq = 1
  while (used.has(seq)) seq++

  const orderNumber = String(seq).padStart(3, '0')
  return `FS-${yy}${mm}${orderNumber}`
}

export async function createInvoice(data: InvoiceData): Promise<Invoice> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${INVOICE_NUMBER_LOCK_KEY}::bigint)`
    const invoiceNumber = await nextInvoiceNumber(tx)

    return tx.invoice.create({
      data: {
        invoiceNumber,
        organizationName: data.organizationName,
        street: data.street || null,
        city: data.city || null,
        postalCode: data.postalCode || null,
        country: data.country || null,
        ico: data.ico || null,
        dic: data.dic || null,
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        email: data.email,
        tier: data.tier,
        billing: data.billing,
        numberOfVehicles: data.numberOfVehicles,
        pricePerVehicle: data.pricePerVehicle,
        totalPrice: data.totalPrice,
        paymentType: data.paymentType || 'stripe',
        locale: data.locale || 'sk',
        sourceRef: data.sourceRef || null,
      },
    })
  })
}

export async function createInvoiceOnce(
  data: InvoiceData & { sourceRef: string },
): Promise<{ invoice: Invoice; created: boolean }> {
  const existing = await prisma.invoice.findUnique({ where: { sourceRef: data.sourceRef } })
  if (existing) return { invoice: existing, created: false }

  try {
    return { invoice: await createInvoice(data), created: true }
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      const raced = await prisma.invoice.findUnique({ where: { sourceRef: data.sourceRef } })
      if (raced) return { invoice: raced, created: false }
    }
    throw error
  }
}

async function requestInvoiceFromHono(invoice: Invoice, sendEmail: boolean): Promise<ArrayBuffer> {
  const secret = process.env.PICTUSWEB_INVOICE_SECRET
  if (!secret) {
    throw new Error('PICTUSWEB_INVOICE_SECRET is not configured')
  }

  const res = await fetch(
    `${process.env.NEXT_PUBLIC_HONO_API_URL}/api/pictusweb/client/fleetsync-invoice`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-invoice-secret': secret },
      signal: AbortSignal.timeout(HONO_TIMEOUT_MS),
      body: JSON.stringify({
        invoiceNumber: invoice.invoiceNumber,
        organizationName: invoice.organizationName,
        street: invoice.street || '',
        city: invoice.city || '',
        postalCode: invoice.postalCode || '',
        country: invoice.country || '',
        ico: invoice.ico || undefined,
        dic: invoice.dic || undefined,
        firstName: invoice.firstName,
        lastName: invoice.lastName,
        email: invoice.email,
        tier: invoice.tier,
        billing: invoice.billing,
        numberOfVehicles: invoice.numberOfVehicles,
        pricePerVehicle: invoice.pricePerVehicle,
        totalPrice: invoice.totalPrice,
        createdAt: invoice.createdAt.toISOString(),
        paymentType: invoice.paymentType,
        sendEmail,
        locale: invoice.locale,
      }),
    },
  )

  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const detail = body?.message || body?.error || 'no error detail'
    throw new Error(`Invoice service responded ${res.status}: ${detail}`)
  }

  return res.arrayBuffer()
}

export async function fetchInvoicePdf(invoice: Invoice): Promise<ArrayBuffer> {
  return requestInvoiceFromHono(invoice, false)
}

export async function deliverInvoiceEmail(invoiceId: string): Promise<InvoiceEmailResult> {
  const invoice = await prisma.invoice.update({
    where: { id: invoiceId },
    data: { emailAttempts: { increment: 1 }, emailLastAttemptAt: new Date() },
  })

  try {
    await requestInvoiceFromHono(invoice, true)
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { emailSentAt: new Date(), emailLastError: null },
    })
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { emailLastError: message.slice(0, 500) },
    })
    console.error(
      `[INVOICE_EMAIL_FAILED] invoice ${invoice.invoiceNumber} (${invoice.id}) to ${invoice.email}, attempt ${invoice.emailAttempts}: ${message}`,
    )
    if (invoice.emailAttempts >= MAX_INVOICE_EMAIL_ATTEMPTS) {
      console.error(
        `[INVOICE_EMAIL_GAVE_UP] invoice ${invoice.invoiceNumber} (${invoice.id}) to ${invoice.email} after ${invoice.emailAttempts} attempts, send it manually from the admin`,
      )
    }
    return { ok: false, error: message }
  }
}

export async function deliverInvoiceEmailWithRetry(invoiceId: string): Promise<InvoiceEmailResult> {
  let result = await deliverInvoiceEmail(invoiceId)
  for (const delay of IMMEDIATE_RETRY_DELAYS_MS) {
    if (result.ok) break
    await new Promise((resolve) => setTimeout(resolve, delay))
    result = await deliverInvoiceEmail(invoiceId)
  }
  return result
}

export async function generateAndSendInvoice(data: InvoiceData): Promise<void> {
  if (data.sourceRef) {
    const { invoice, created } = await createInvoiceOnce({ ...data, sourceRef: data.sourceRef })
    if (!created) return
    await deliverInvoiceEmailWithRetry(invoice.id)
    return
  }

  const invoice = await createInvoice(data)
  await deliverInvoiceEmailWithRetry(invoice.id)
}

export async function retryUnsentInvoiceEmails(): Promise<{
  retried: number
  sent: number
  failed: number
}> {
  const due = await prisma.invoice.findMany({
    where: {
      deletedAt: null,
      emailSentAt: null,
      emailAttempts: { gte: 1, lt: MAX_INVOICE_EMAIL_ATTEMPTS },
      emailLastAttemptAt: { lt: new Date(Date.now() - SCHEDULED_RETRY_MIN_AGE_MS) },
    },
    orderBy: { emailLastAttemptAt: 'asc' },
    take: SCHEDULED_RETRY_BATCH,
    select: { id: true },
  })

  let sent = 0
  for (const { id } of due) {
    const result = await deliverInvoiceEmail(id)
    if (result.ok) sent++
  }

  return { retried: due.length, sent, failed: due.length - sent }
}
