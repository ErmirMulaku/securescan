import { isIP } from 'node:net'
import type { NextFunction, Request, Response } from 'express'

// Set on every request by the Lambda Web Adapter: the Lambda event's requestContext as JSON.
// The adapter *replaces* any header of this name the client sent, so on Lambda its content
// comes from AWS, not from the client.
export const REQUEST_CONTEXT_HEADER = 'x-amzn-request-context'

// The client address AWS saw, from the request context JSON. Function URLs and HTTP APIs use
// http.sourceIp; REST APIs use identity.sourceIp. Anything else (missing, not JSON, not an IP)
// gives undefined.
export function sourceIpFromRequestContext(
  header: string | string[] | undefined,
): string | undefined {
  if (typeof header !== 'string') return undefined
  let context: unknown
  try {
    context = JSON.parse(header)
  } catch {
    return undefined
  }
  const ip = readPath(context, 'http', 'sourceIp') ?? readPath(context, 'identity', 'sourceIp')
  return typeof ip === 'string' && isIP(ip) !== 0 ? ip : undefined
}

function readPath(value: unknown, outer: string, inner: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  const section: unknown = (value as Record<string, unknown>)[outer]
  if (typeof section !== 'object' || section === null) return undefined
  return (section as Record<string, unknown>)[inner]
}

// Express middleware for CLIENT_IP_SOURCE=lambda-url: replaces req.ip, which the rate limits and
// the audit log read, with the address from the adapter header. X-Forwarded-For is ignored.
// Without a usable header req.ip is undefined: all such requests share one rate-limit bucket
// (stricter, never looser).
export function lambdaClientIp(req: Request, _res: Response, next: NextFunction): void {
  const ip = sourceIpFromRequestContext(req.headers[REQUEST_CONTEXT_HEADER])
  // req.ip is a getter on Express's request prototype; this own property hides it
  Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true })
  next()
}
