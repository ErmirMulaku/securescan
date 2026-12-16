import type { Scan } from '../scans'

// A scan as the API returns it. One value is an attack on purpose: a site controls its own headers.
export const XSS_VALUE = '<script>alert(document.cookie)</script><img src=x onerror="alert(1)">'

export function scanFixture(overrides: Partial<Scan> = {}): Scan {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    url: 'http://example.com',
    finalUrl: 'https://example.com/',
    score: 55,
    grade: 'D',
    createdAt: '2026-12-16T12:00:00.000Z',
    results: [
      {
        id: 'hsts',
        label: 'Strict-Transport-Security',
        status: 'pass',
        points: 20,
        maxPoints: 20,
        value: 'max-age=31536000',
        explanation: 'Browsers will only use HTTPS.',
        fixTip: null,
      },
      {
        id: 'csp',
        label: 'Content-Security-Policy',
        status: 'fail',
        points: 0,
        maxPoints: 25,
        value: null,
        explanation: 'No policy.',
        fixTip: 'Send a Content-Security-Policy.',
      },
      {
        id: 'version-disclosure',
        label: 'Server version',
        status: 'warn',
        points: -5,
        maxPoints: 0,
        value: XSS_VALUE,
        explanation: 'The server reveals its version.',
        fixTip: 'Hide version numbers.',
      },
    ],
    ...overrides,
  }
}
