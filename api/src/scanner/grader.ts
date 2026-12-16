import { CHECK_TEXTS, type CheckId, type CheckStatus } from './check-texts.js'

// Node gives header names in lower case; Set-Cookie is an array, the others are strings
export type ResponseHeaders = Record<string, string | string[] | undefined>

export interface CheckResult {
  id: CheckId
  label: string
  status: CheckStatus
  points: number
  maxPoints: number
  // What the site sent, as plain text (null when missing). Shown with {{ }} in Vue, never as HTML.
  value: string | null
  explanation: string
  fixTip: string | null
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface GradeReport {
  score: number
  grade: Grade
  results: CheckResult[]
}

const SIX_MONTHS_SECONDS = 15_552_000
const VERSION_PENALTY = 5
// Long CSPs exist; a cap keeps one hostile header from filling the database
const MAX_VALUE_LENGTH = 1000

// A pure function: same headers in, same report out. No network, no clock, easy to test.
export function gradeHeaders(headers: ResponseHeaders): GradeReport {
  const csp = parseCsp(readHeader(headers, 'content-security-policy'))
  const results = [
    checkCsp(headers, csp),
    checkHsts(headers),
    checkFraming(headers, csp),
    checkContentTypeOptions(headers),
    checkReferrerPolicy(headers),
    checkPermissionsPolicy(headers),
    checkCookies(headers),
    checkVersionDisclosure(headers),
  ]
  const total = results.reduce((sum, result) => sum + result.points, 0)
  const score = Math.min(100, Math.max(0, total))
  return { score, grade: gradeFor(score), results }
}

export function gradeFor(score: number): Grade {
  if (score >= 90) return 'A'
  if (score >= 75) return 'B'
  if (score >= 60) return 'C'
  if (score >= 40) return 'D'
  return 'F'
}

function result(
  id: CheckId,
  status: CheckStatus,
  points: number,
  maxPoints: number,
  value: string | null,
): CheckResult {
  const text = CHECK_TEXTS[id]
  return {
    id,
    label: text.label,
    status,
    points,
    maxPoints,
    value: value === null ? null : truncate(value),
    explanation: text.explanation[status],
    fixTip: status === 'pass' ? null : text.fixTip,
  }
}

function checkCsp(headers: ResponseHeaders, csp: Map<string, string[]> | null): CheckResult {
  const value = readHeader(headers, 'content-security-policy')
  if (csp === null) return result('csp', 'fail', 0, 25, null)

  // Without script-src, browsers use default-src for scripts; without either, scripts are unrestricted
  const scriptSources = csp.get('script-src') ?? csp.get('default-src')
  const unsafe =
    scriptSources === undefined ||
    scriptSources.includes("'unsafe-inline'") ||
    scriptSources.includes("'unsafe-eval'")
  return unsafe ? result('csp', 'warn', 10, 25, value) : result('csp', 'pass', 25, 25, value)
}

function checkHsts(headers: ResponseHeaders): CheckResult {
  const value = readHeader(headers, 'strict-transport-security')
  if (value === null) return result('hsts', 'fail', 0, 20, null)

  const maxAge = Number(/max-age\s*=\s*"?(\d+)"?/i.exec(value)?.[1] ?? 0)
  if (maxAge >= SIX_MONTHS_SECONDS) return result('hsts', 'pass', 20, 20, value)
  // max-age=0 tells browsers to forget HTTPS-only: as good as missing
  if (maxAge === 0) return result('hsts', 'fail', 0, 20, value)
  return result('hsts', 'warn', 10, 20, value)
}

function checkFraming(headers: ResponseHeaders, csp: Map<string, string[]> | null): CheckResult {
  const frameAncestors = csp?.get('frame-ancestors')
  if (frameAncestors !== undefined) {
    return result('framing', 'pass', 15, 15, `frame-ancestors ${frameAncestors.join(' ')}`)
  }
  const value = readHeader(headers, 'x-frame-options')
  if (value === null) return result('framing', 'fail', 0, 15, null)
  const mode = value.trim().toUpperCase()
  if (mode === 'DENY' || mode === 'SAMEORIGIN') return result('framing', 'pass', 15, 15, value)
  // e.g. ALLOW-FROM, which modern browsers ignore
  return result('framing', 'warn', 0, 15, value)
}

function checkContentTypeOptions(headers: ResponseHeaders): CheckResult {
  const value = readHeader(headers, 'x-content-type-options')
  if (value === null) return result('content-type-options', 'fail', 0, 10, null)
  return value.trim().toLowerCase() === 'nosniff'
    ? result('content-type-options', 'pass', 10, 10, value)
    : result('content-type-options', 'warn', 0, 10, value)
}

function checkReferrerPolicy(headers: ResponseHeaders): CheckResult {
  const value = readHeader(headers, 'referrer-policy')
  if (value === null || value.trim() === '') return result('referrer-policy', 'fail', 0, 10, value)
  // A comma list is allowed; browsers use the last value they understand
  const policies = value.split(',').map((policy) => policy.trim().toLowerCase())
  return policies.at(-1) === 'unsafe-url'
    ? result('referrer-policy', 'fail', 0, 10, value)
    : result('referrer-policy', 'pass', 10, 10, value)
}

function checkPermissionsPolicy(headers: ResponseHeaders): CheckResult {
  const value = readHeader(headers, 'permissions-policy')
  if (value === null) return result('permissions-policy', 'fail', 0, 10, null)
  return value.trim() === ''
    ? result('permissions-policy', 'warn', 0, 10, value)
    : result('permissions-policy', 'pass', 10, 10, value)
}

function checkCookies(headers: ResponseHeaders): CheckResult {
  const raw = headers['set-cookie']
  const cookies = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]
  if (cookies.length === 0) return result('cookies', 'pass', 10, 10, null)

  // Only cookie names and missing flags are kept: cookie values are none of our business
  const problems = cookies.flatMap((cookie) => {
    const [pair = '', ...attributes] = cookie.split(';').map((part) => part.trim())
    const name = pair.split('=')[0] ?? ''
    const flags = attributes.map((attribute) => attribute.toLowerCase())
    const missing = [
      flags.includes('secure') ? null : 'Secure',
      flags.includes('httponly') ? null : 'HttpOnly',
      flags.some((flag) => flag.startsWith('samesite=')) ? null : 'SameSite',
    ].filter((flag) => flag !== null)
    return missing.length > 0 ? [`${name}: missing ${missing.join(', ')}`] : []
  })

  return problems.length === 0
    ? result('cookies', 'pass', 10, 10, `${cookies.length} cookie(s), all flags set`)
    : result('cookies', 'fail', 0, 10, problems.join('; '))
}

// "nginx/1.18.0", "PHP/8.1", "Apache/2" … but not plain "nginx" or "cloudflare"
const VERSION_PATTERN = /\/\s*v?\d|\d+\.\d+/

function checkVersionDisclosure(headers: ResponseHeaders): CheckResult {
  const sent = [readHeader(headers, 'server'), readHeader(headers, 'x-powered-by')].filter(
    (value): value is string => value !== null,
  )
  const withVersion = sent.filter((value) => VERSION_PATTERN.test(value))
  if (withVersion.length > 0) {
    return result('version-disclosure', 'warn', -VERSION_PENALTY, 0, withVersion.join(', '))
  }
  // Show what was sent (e.g. "github.com"), so "no version" is visible, not just "nothing"
  return result('version-disclosure', 'pass', 0, 0, sent.length > 0 ? sent.join(', ') : null)
}

function readHeader(headers: ResponseHeaders, name: string): string | null {
  const value = headers[name]
  if (value === undefined) return null
  return Array.isArray(value) ? value.join(', ') : value
}

// "default-src 'self'; script-src 'self' cdn.example" → { default-src: ['self'], script-src: [...] }
function parseCsp(value: string | null): Map<string, string[]> | null {
  if (value === null || value.trim() === '') return null
  const directives = new Map<string, string[]>()
  for (const part of value.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    // The first occurrence of a directive wins, as in browsers
    // Keywords like 'unsafe-inline' are case-insensitive, so compare in lower case
    if (name && !directives.has(name.toLowerCase())) {
      directives.set(
        name.toLowerCase(),
        sources.map((source) => source.toLowerCase()),
      )
    }
  }
  return directives
}

function truncate(value: string): string {
  return value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value
}
