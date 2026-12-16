import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'sid'
export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000
export const SESSION_IDLE_MS = 30 * 60 * 1000
// Writing lastSeenAt on every request would mean a database write per click
export const LAST_SEEN_UPDATE_MS = 60 * 1000

// 32 random bytes = 256 bits: impossible to guess, and URL/cookie safe as base64url
export function newRandomToken(): string {
  return randomBytes(32).toString('base64url')
}

// HMAC-SHA-256 with SESSION_SECRET as the key. No argon2 needed: the token is 256 random bits,
// not a human password, so there is nothing to brute-force, and this runs on every request.
// The key adds a kill switch: change SESSION_SECRET and every stored hash stops matching, which
// signs everyone out at once (e.g. after a leak). A database copy alone cannot check a guess.
export function hashToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex')
}

// A normal === stops at the first different character, so its timing leaks how much of a guess
// was right. timingSafeEqual always compares every byte.
export function tokensMatch(received: string, expected: string): boolean {
  const a = Buffer.from(received)
  const b = Buffer.from(expected)
  // timingSafeEqual throws on different lengths. The length itself is not secret.
  return a.length === b.length && timingSafeEqual(a, b)
}

export interface SessionTimes {
  expiresAt: Date
  lastSeenAt: Date
}

export function isSessionActive(session: SessionTimes, now: Date): boolean {
  const notTooOld = session.expiresAt.getTime() > now.getTime()
  const recentlyUsed = now.getTime() - session.lastSeenAt.getTime() < SESSION_IDLE_MS
  return notTooOld && recentlyUsed
}

export function needsLastSeenUpdate(session: SessionTimes, now: Date): boolean {
  return now.getTime() - session.lastSeenAt.getTime() >= LAST_SEEN_UPDATE_MS
}
