import type { CookieOptions, Request } from 'express'
import type { Env } from '../config/env.js'
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from './session-token.js'

export function sessionCookieOptions(env: Env): CookieOptions {
  return {
    // JavaScript cannot read the cookie (document.cookie does not show it), so an XSS bug
    // cannot steal the session
    httpOnly: true,
    // The browser does not send it with cross-site POSTs, forms or fetches: the main CSRF defence
    sameSite: 'lax',
    // Only sent over HTTPS, so nobody on the network can read it. Always on in production,
    // whatever COOKIE_SECURE says: a config mistake cannot switch it off there.
    secure: env.NODE_ENV === 'production' || env.COOKIE_SECURE,
    path: '/',
    maxAge: SESSION_MAX_AGE_MS,
  }
}

export function readSessionCookie(req: Request): string | undefined {
  // cookie-parser fills req.cookies; anything that is not a plain string is ignored
  const value: unknown = req.cookies?.[SESSION_COOKIE]
  return typeof value === 'string' && value !== '' ? value : undefined
}
