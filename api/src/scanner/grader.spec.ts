import { CHECK_TEXTS, type CheckId } from './check-texts.js'
import { gradeFor, gradeHeaders, type ResponseHeaders } from './grader.js'

// Headers that pass every check: 100 points
const PERFECT: ResponseHeaders = {
  'content-security-policy': "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=()',
  'set-cookie': ['session=abc; Secure; HttpOnly; SameSite=Lax'],
}

function check(headers: ResponseHeaders, id: CheckId) {
  const found = gradeHeaders(headers).results.find((result) => result.id === id)
  if (!found) throw new Error(`no result for ${id}`)
  return found
}

function without(name: string): ResponseHeaders {
  const { [name]: _removed, ...rest } = PERFECT
  return rest
}

describe('gradeHeaders', () => {
  it('gives 100 and an A when every check passes', () => {
    const report = gradeHeaders(PERFECT)
    expect(report.score).toBe(100)
    expect(report.grade).toBe('A')
    expect(report.results.every((result) => result.status === 'pass')).toBe(true)
  })

  it('gives 10 (cookies: none set) and an F for a response with no security headers', () => {
    const report = gradeHeaders({})
    expect(report.score).toBe(10)
    expect(report.grade).toBe('F')
  })

  it('gives every result a label, explanation, and a fix tip unless it passed', () => {
    for (const result of gradeHeaders({}).results) {
      expect(result.label).toBe(CHECK_TEXTS[result.id].label)
      expect(result.explanation.length).toBeGreaterThan(10)
      expect(result.fixTip === null).toBe(result.status === 'pass')
    }
  })
})

describe('Content-Security-Policy (25)', () => {
  it('full points without unsafe-inline or unsafe-eval in script-src', () => {
    expect(check(PERFECT, 'csp')).toMatchObject({ status: 'pass', points: 25 })
  })

  it.each([
    ["script-src 'self' 'unsafe-inline'", 'unsafe-inline'],
    ["script-src 'self' 'UNSAFE-EVAL'", 'unsafe-eval (any case)'],
    ["default-src 'self' 'unsafe-inline'", 'unsafe-inline via default-src'],
    ["img-src 'self'", 'no script-src or default-src: scripts unrestricted'],
  ])('10 points for "%s" (%s)', (policy) => {
    expect(check({ 'content-security-policy': policy }, 'csp')).toMatchObject({
      status: 'warn',
      points: 10,
    })
  })

  it('0 points when missing', () => {
    expect(check({}, 'csp')).toMatchObject({ status: 'fail', points: 0, value: null })
  })
})

describe('Strict-Transport-Security (20)', () => {
  it('full points at exactly 6 months', () => {
    expect(check({ 'strict-transport-security': 'max-age=15552000' }, 'hsts').points).toBe(20)
  })

  it('10 points below 6 months', () => {
    expect(check({ 'strict-transport-security': 'max-age=15551999' }, 'hsts')).toMatchObject({
      status: 'warn',
      points: 10,
    })
  })

  it('0 points for max-age=0 (switches HSTS off) or when missing', () => {
    expect(check({ 'strict-transport-security': 'max-age=0' }, 'hsts').points).toBe(0)
    expect(check({}, 'hsts').points).toBe(0)
  })
})

describe('Framing (15)', () => {
  it.each(['DENY', 'sameorigin'])('full points for X-Frame-Options: %s', (value) => {
    expect(check({ 'x-frame-options': value }, 'framing').points).toBe(15)
  })

  it('full points for CSP frame-ancestors alone', () => {
    expect(check({ 'content-security-policy': "frame-ancestors 'self'" }, 'framing').points).toBe(
      15,
    )
  })

  it('0 points for the obsolete ALLOW-FROM, or nothing', () => {
    expect(check({ 'x-frame-options': 'ALLOW-FROM https://a.example' }, 'framing').points).toBe(0)
    expect(check({}, 'framing').points).toBe(0)
  })
})

describe('X-Content-Type-Options (10)', () => {
  it('full points for nosniff only', () => {
    expect(check({ 'x-content-type-options': 'nosniff' }, 'content-type-options').points).toBe(10)
    expect(check({ 'x-content-type-options': 'sniff' }, 'content-type-options').points).toBe(0)
    expect(check({}, 'content-type-options').points).toBe(0)
  })
})

describe('Referrer-Policy (10)', () => {
  it('full points when present and not unsafe-url', () => {
    expect(check({ 'referrer-policy': 'no-referrer' }, 'referrer-policy').points).toBe(10)
  })

  it('0 points for unsafe-url (the last value counts) or when missing', () => {
    expect(check({ 'referrer-policy': 'no-referrer, unsafe-url' }, 'referrer-policy').points).toBe(
      0,
    )
    expect(check({}, 'referrer-policy').points).toBe(0)
  })
})

describe('Permissions-Policy (10)', () => {
  it('full points when present, 0 when missing', () => {
    expect(check({ 'permissions-policy': 'geolocation=()' }, 'permissions-policy').points).toBe(10)
    expect(check({}, 'permissions-policy').points).toBe(0)
  })
})

describe('Cookies (10)', () => {
  it('full points when no cookies are set', () => {
    expect(check({}, 'cookies')).toMatchObject({ status: 'pass', points: 10 })
  })

  it('0 points when any cookie misses a flag, naming the cookie but never its value', () => {
    const result = check(
      {
        'set-cookie': [
          'good=1; Secure; HttpOnly; SameSite=Strict',
          'session=s3cret-value; Secure; Path=/',
        ],
      },
      'cookies',
    )
    expect(result).toMatchObject({
      status: 'fail',
      points: 0,
      value: 'session: missing HttpOnly, SameSite',
    })
    expect(result.value).not.toContain('s3cret-value')
  })
})

describe('version penalty (-5)', () => {
  it.each([
    ['server', 'nginx/1.18.0'],
    ['server', 'Apache/2'],
    ['x-powered-by', 'PHP/8.1.2'],
    ['x-powered-by', 'Express 4.18'],
  ])('takes 5 points when %s is "%s"', (name, value) => {
    const report = gradeHeaders({ ...PERFECT, [name]: value })
    expect(report.score).toBe(95)
    expect(check({ [name]: value }, 'version-disclosure').points).toBe(-5)
  })

  it.each(['nginx', 'cloudflare', 'Express'])('no penalty for "%s" (no version)', (value) => {
    expect(gradeHeaders({ ...PERFECT, server: value }).score).toBe(100)
  })

  it('shows the Server value even when it has no version', () => {
    expect(check({ server: 'github.com' }, 'version-disclosure')).toMatchObject({
      status: 'pass',
      points: 0,
      value: 'github.com',
    })
  })

  it('never goes below 0', () => {
    expect(gradeHeaders({ 'set-cookie': ['a=1'], server: 'nginx/1.0' }).score).toBe(0)
  })
})

describe('grade boundaries', () => {
  it.each([
    [100, 'A'],
    [90, 'A'],
    [89, 'B'],
    [75, 'B'],
    [74, 'C'],
    [60, 'C'],
    [59, 'D'],
    [40, 'D'],
    [39, 'F'],
    [0, 'F'],
  ])('%i → %s', (score, grade) => {
    expect(gradeFor(score)).toBe(grade)
  })

  it('a real combination: missing CSP (−25) and HSTS (−20) gives 55, a D', () => {
    const report = gradeHeaders(without('strict-transport-security'))
    const noCsp = { ...without('content-security-policy'), 'x-frame-options': 'DENY' }
    expect(report.score).toBe(80)
    const both = gradeHeaders({ ...noCsp, 'strict-transport-security': undefined })
    expect(both.score).toBe(55)
    expect(both.grade).toBe('D')
  })

  it('cuts very long header values', () => {
    const result = check({ 'content-security-policy': `default-src ${'a'.repeat(5000)}` }, 'csp')
    expect(result.value?.length).toBeLessThanOrEqual(1001)
  })
})
