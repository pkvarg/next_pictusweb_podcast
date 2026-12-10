import { describe, it, expect } from 'vitest'
import { getClientIP } from '@/lib/rateLimit'

describe('getClientIP', () => {
  it('trusts Cloudflare’s header over a client-supplied X-Forwarded-For', () => {
    const headers = new Headers({
      'cf-connecting-ip': '203.0.113.7',
      'x-forwarded-for': '198.51.100.1, 203.0.113.7',
    })

    expect(getClientIP(headers)).toBe('203.0.113.7')
  })

  it('falls back to the first X-Forwarded-For entry, then X-Real-IP', () => {
    expect(getClientIP(new Headers({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }))).toBe(
      '198.51.100.1',
    )
    expect(getClientIP(new Headers({ 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2')
  })

  it('answers "unknown" when no header is present', () => {
    expect(getClientIP(new Headers())).toBe('unknown')
  })
})
