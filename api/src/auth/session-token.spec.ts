import {
  hashToken,
  isSessionActive,
  needsLastSeenUpdate,
  newRandomToken,
  SESSION_IDLE_MS,
  tokensMatch,
} from './session-token.js'

const MINUTE = 60_000

describe('newRandomToken', () => {
  it('makes 32 random bytes as base64url (43 characters, cookie-safe)', () => {
    const token = newRandomToken()
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 1000 }, newRandomToken))
    expect(tokens.size).toBe(1000)
  })
})

describe('hashToken', () => {
  const secret = 'a-test-secret-that-is-at-least-32-chars'

  it('gives an HMAC-SHA-256 hex digest that is not the token itself', () => {
    const token = newRandomToken()
    const hash = hashToken(token, secret)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain(token)
    expect(hashToken(token, secret)).toBe(hash)
  })

  it('gives a different hash with a different secret (rotating it signs everyone out)', () => {
    const token = newRandomToken()
    expect(hashToken(token, `${secret}-rotated`)).not.toBe(hashToken(token, secret))
  })
})

describe('tokensMatch', () => {
  it('is true only for the exact same value', () => {
    expect(tokensMatch('abc123', 'abc123')).toBe(true)
    expect(tokensMatch('abc124', 'abc123')).toBe(false)
  })

  it('returns false (does not throw) for different lengths or an empty header', () => {
    expect(tokensMatch('abc', 'abc123')).toBe(false)
    expect(tokensMatch('', 'abc123')).toBe(false)
  })
})

describe('session timing', () => {
  const now = new Date('2026-12-16T12:00:00Z')
  const ago = (ms: number) => new Date(now.getTime() - ms)
  const fromNow = (ms: number) => new Date(now.getTime() + ms)

  it('is active when used recently and not past the 8-hour limit', () => {
    expect(isSessionActive({ lastSeenAt: ago(MINUTE), expiresAt: fromNow(MINUTE) }, now)).toBe(true)
  })

  it('ends after 30 minutes without use', () => {
    expect(
      isSessionActive({ lastSeenAt: ago(SESSION_IDLE_MS), expiresAt: fromNow(MINUTE) }, now),
    ).toBe(false)
  })

  it('ends at expiresAt even when used a second ago', () => {
    expect(isSessionActive({ lastSeenAt: ago(1000), expiresAt: now }, now)).toBe(false)
  })

  it('updates lastSeenAt at most once a minute', () => {
    expect(needsLastSeenUpdate({ lastSeenAt: ago(59_000), expiresAt: fromNow(MINUTE) }, now)).toBe(
      false,
    )
    expect(needsLastSeenUpdate({ lastSeenAt: ago(MINUTE), expiresAt: fromNow(MINUTE) }, now)).toBe(
      true,
    )
  })
})
