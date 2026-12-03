import { NextRequest, NextResponse } from 'next/server'
import { isAdminSession } from '@/lib/adminGuard'
import { sameOriginOk } from '@/lib/sameOrigin'
import { createInvoice, deliverInvoiceEmail } from '@/lib/generateInvoice'

export async function POST(request: NextRequest) {
  if (!sameOriginOk(request) || !(await isAdminSession())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const body = await request.json()
    const {
      organizationName, street, city, postalCode, country,
      ico, dic, firstName, lastName, email,
      tier, billing, numberOfVehicles, pricePerVehicle, totalPrice,
      paymentType = 'stripe', sendEmail = true, locale = 'sk',
    } = body

    if (!organizationName || !email || !tier || !billing || !numberOfVehicles || !pricePerVehicle || totalPrice == null) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const invoice = await createInvoice({
      organizationName, street, city, postalCode, country,
      ico, dic, firstName, lastName, email,
      tier, billing, numberOfVehicles, pricePerVehicle, totalPrice,
      paymentType, locale,
    })

    if (sendEmail) {
      const result = await deliverInvoiceEmail(invoice.id)
      if (!result.ok) {
        return NextResponse.json(
          {
            error: `Invoice ${invoice.invoiceNumber} was created, but the email was not sent: ${result.error}`,
            invoiceNumber: invoice.invoiceNumber,
            invoiceId: invoice.id,
          },
          { status: 502 },
        )
      }
    }

    return NextResponse.json({
      success: true,
      invoiceNumber: invoice.invoiceNumber,
      invoiceId: invoice.id,
    })
  } catch (error) {
    console.error('Invoice create error:', error)
    return NextResponse.json({ error: 'Failed to create invoice' }, { status: 500 })
  }
}
