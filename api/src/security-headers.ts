import type { RequestHandler } from 'express'
import helmet from 'helmet'
import type { Env } from './config/env.js'

// One policy for the whole site: the built Vue app and the API are served from the same origin.
// The Vue build is plain files (/assets/index-….js and .css), so nothing inline is needed.
export const CONTENT_SECURITY_POLICY = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'font-src': ["'self'"],
  'object-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
}

export function securityHeaders(env: Env): RequestHandler[] {
  return [
    helmet({
      contentSecurityPolicy: {
        // Only the directives above. Helmet's defaults would add upgrade-insecure-requests,
        // which breaks `npm run start:prod` on http://localhost.
        useDefaults: false,
        directives: CONTENT_SECURITY_POLICY,
      },
      // Browsers only honour HSTS over HTTPS, and it is hard to undo, so production only
      strictTransportSecurity:
        env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
      // Same rule as frame-ancestors 'none', for older browsers that ignore CSP
      xFrameOptions: { action: 'deny' },
    }),
    // Helmet does not set this one
    (_req, res, next) => {
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
      next()
    },
  ]
}
