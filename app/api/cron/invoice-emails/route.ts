import { NextRequest, NextResponse } from 'next/server'
import { retryUnsentInvoiceEmails } from '@/lib/generateInvoice'

/**
 * Retries invoice emails that were attempted but never delivered. Intended to be called on an
 * interval by a scheduler (n8n), the same token-protected pattern as the other crons.
 * Token-protected (CRON_TOKEN or ONBOARDING_HEALTH_TOKEN).
 */
export async function GET(request: NextRequest) {
  const expected = process.env.CRON_TOKEN || process.env.ONBOARDING_HEALTH_TOKEN
  if (!expected) {
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  const url = new URL(request.url)
  const provided =
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    url.searchParams.get('token') ||
    ''
  if (provided !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    return NextResponse.json(await retryUnsentInvoiceEmails())
  } catch (error) {
    console.error('INVOICE_EMAIL_RETRY_ERROR', error)
    return NextResponse.json({ error: 'Invoice email retry failed' }, { status: 500 })
  }
}
