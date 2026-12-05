const SECRET_HEADER = 'x-pictusweb-secret'

// Secret header for other server-side calls to hono (for example the public /api/contact
// route, where it exempts this server from hono's per-visitor rate limit). Empty when the
// secret is not configured, so the call still goes out.
export function honoSecretHeaders(): Record<string, string> {
  const secret = process.env.PICTUSWEB_API_SECRET
  return secret ? { [SECRET_HEADER]: secret } : {}
}

// POSTs JSON to a hono_bun /api/pictusweb/client/* endpoint with the shared secret.
// Server-only: the secret must never reach browser code. Async on purpose so a missing
// secret surfaces as a rejected promise that fire-and-forget callers catch.
export async function postToHono(
  endpoint: string,
  body: unknown,
  options: { signal?: AbortSignal } = {},
): Promise<Response> {
  const secret = process.env.PICTUSWEB_API_SECRET
  if (!secret) {
    throw new Error('PICTUSWEB_API_SECRET is not configured')
  }

  return fetch(`${process.env.NEXT_PUBLIC_HONO_API_URL}/api/pictusweb/client/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [SECRET_HEADER]: secret },
    body: JSON.stringify(body),
    signal: options.signal,
  })
}
