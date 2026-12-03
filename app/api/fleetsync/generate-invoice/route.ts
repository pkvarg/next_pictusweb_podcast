import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/db/db'
import { fetchInvoicePdf } from '@/lib/generateInvoice'

export async function POST(request: NextRequest) {
  try {
    const { sessionId } = await request.json().catch(() => ({}))

    if (!sessionId || typeof sessionId !== 'string' || sessionId.length > 255) {
      return NextResponse.json({ error: 'sessionId is required' }, { status: 400 })
    }

    const invoice = await prisma.invoice.findUnique({ where: { sourceRef: sessionId } })

    if (!invoice || invoice.deletedAt) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    }

    const pdfBuffer = await fetchInvoicePdf(invoice)

    return new NextResponse(pdfBuffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="fleetsync-faktura-${invoice.invoiceNumber}.pdf"`,
        'Content-Length': pdfBuffer.byteLength.toString(),
      },
    })
  } catch (error) {
    console.error('Invoice generation error:', error)
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 })
  }
}
