import prisma from '@/db/db'

const WINDOW_MS = 2 * 60 * 60 * 1000

// Dev switch shared with /api/fleetsync/verify-code: both flags are needed.
export function verificationSkipped(): boolean {
  return (
    process.env.NEXT_PUBLIC_SKIP_VERIFICATION === 'true' &&
    process.env.SKIP_VERIFICATION_ALLOWED === 'true'
  )
}

// True when a signup code sent to this email / phone was confirmed recently. The browser's
// own "verified" flag is not evidence: the signup routes ask the database instead.
export async function contactVerified(
  purpose: 'onboard_email' | 'onboard_phone',
  identifiers: (string | null | undefined)[],
): Promise<boolean> {
  const candidates = [...new Set(identifiers.filter((value): value is string => !!value))]
  if (candidates.length === 0) return false

  const record = await prisma.verificationCode.findFirst({
    where: {
      userId: { in: candidates },
      purpose,
      usedAt: { gte: new Date(Date.now() - WINDOW_MS) },
    },
    select: { id: true },
  })
  return !!record
}

// What the signup routes may record about the contact details in the request. The email
// must have been confirmed; so must a Slovak mobile number. Other numbers may stay
// unconfirmed (SMS delivery abroad is not guaranteed) and are then stored as unverified.
export async function signupVerification(
  email: string,
  rawPhone: string | null | undefined,
  normalizedPhone: string | null,
): Promise<{ ok: true; phoneVerified: boolean } | { ok: false; error: string }> {
  if (verificationSkipped()) return { ok: true, phoneVerified: !!normalizedPhone }

  if (!(await contactVerified('onboard_email', [email]))) {
    return { ok: false, error: 'EMAIL_NOT_VERIFIED' }
  }

  const phoneVerified = await contactVerified('onboard_phone', [rawPhone, normalizedPhone])
  if (!phoneVerified && normalizedPhone?.startsWith('+421')) {
    return { ok: false, error: 'PHONE_NOT_VERIFIED' }
  }
  return { ok: true, phoneVerified }
}
