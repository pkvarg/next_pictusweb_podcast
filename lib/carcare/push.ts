import * as webpush from 'web-push'
import prisma from '@/db/db'

let configured = false

function ensureConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT || 'mailto:info@pictusweb.sk'
  if (!publicKey || !privateKey) return false
  if (!configured) {
    webpush.setVapidDetails(subject, publicKey, privateKey)
    configured = true
  }
  return true
}

export interface PushPayload {
  title: string
  body: string
  url?: string
  tag?: string
}

// A subscription created with a different VAPID public key can never be delivered
// with ours (Mozilla: 401 errno 109, FCM: 403 "does not correspond to the sender").
// Matched on the response text, not the bare status, so a broken server key
// can't wipe every subscription.
function isKeyMismatch(statusCode: number | undefined, body: string): boolean {
  if (statusCode !== 401 && statusCode !== 403) return false
  return /public key mismatch|does not correspond to the sender/i.test(body)
}

// Send a web-push notification to every subscription of a user. Expired/unsubscribed
// endpoints (404/410) and key-mismatched ones are pruned. Returns how many were delivered.
export async function sendPush(userId: string, payload: PushPayload): Promise<number> {
  if (!ensureConfigured()) throw new Error('VAPID keys not configured')

  const subs = await prisma.pushSubscription.findMany({ where: { userId } })
  let sent = 0
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
      )
      sent++
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode
      const body = String((error as { body?: unknown })?.body ?? '')
      if (statusCode === 404 || statusCode === 410 || isKeyMismatch(statusCode, body)) {
        await prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } })
      } else {
        console.error('carcare push send failed:', statusCode, error)
      }
    }
  }
  return sent
}
