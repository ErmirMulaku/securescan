import { applyDecorators, Injectable, UseGuards } from '@nestjs/common'
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import type { AuthContext } from '../auth/auth.types.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

// Every limit in the app, in one place
const LIMITS = {
  login: { ttl: MINUTE, limit: 5 }, // per IP
  register: { ttl: HOUR, limit: 3 }, // per IP
  scan: { ttl: MINUTE, limit: 10 }, // per user
  upload: { ttl: MINUTE, limit: 5 }, // per user
} as const

export type RateLimitName = keyof typeof LIMITS

// Counters live in memory (one server). Imported once, in AppModule.
export const RateLimitModule = ThrottlerModule.forRoot({
  throttlers: Object.entries(LIMITS).map(([name, limit]) => ({ name, ...limit })),
  errorMessage: 'Too many attempts. Try again later.',
})

// Counts per signed-in user when there is one, otherwise per IP address. Per user matters for
// scans: one account cannot get around the limit by switching networks, and people sharing an
// office IP do not use up each other's scans.
@Injectable()
export class UserOrIpThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(request: Record<string, unknown>): Promise<string> {
    // Set by the global AuthGuard, which runs before this guard
    const auth = request.auth as AuthContext | undefined
    return Promise.resolve(auth ? `user:${auth.user.id}` : `ip:${String(request.ip)}`)
  }
}

// @RateLimit('scan') on a route: only that one limit applies (the throttler would otherwise
// check every configured limit on every route it guards)
export function RateLimit(name: RateLimitName) {
  const others = Object.keys(LIMITS).filter((other) => other !== name)
  return applyDecorators(
    UseGuards(UserOrIpThrottlerGuard),
    SkipThrottle(Object.fromEntries(others.map((other) => [other, true]))),
  )
}
