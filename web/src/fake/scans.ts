// TODO later phase: replace with scans from the real API. Everything here is made up.

export type HeaderStatus = 'pass' | 'warn' | 'fail'

export interface FakeHeader {
  name: string
  // null means the site did not send this header
  value: string | null
  status: HeaderStatus
}

export interface FakeScan {
  id: string
  url: string
  grade: string
  scannedAt: string
  headers: FakeHeader[]
}

export const fakeScans: FakeScan[] = [
  {
    id: 'demo-1',
    url: 'https://example.com',
    grade: 'C',
    scannedAt: '2026-12-15T14:32:00Z',
    headers: [
      {
        name: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains',
        status: 'pass',
      },
      { name: 'Content-Security-Policy', value: null, status: 'fail' },
      { name: 'X-Content-Type-Options', value: 'nosniff', status: 'pass' },
      { name: 'Referrer-Policy', value: 'unsafe-url', status: 'warn' },
      // A scanned site controls its own header values. This one is an attack on purpose:
      // shown with {{ }} it stays harmless text, with v-html it would run.
      {
        name: 'X-Powered-By',
        value: '<img src=x onerror="alert(document.cookie)">',
        status: 'warn',
      },
    ],
  },
  {
    id: 'demo-2',
    url: 'https://shop.example.org/checkout',
    grade: 'A',
    scannedAt: '2026-12-14T09:05:00Z',
    headers: [
      { name: 'Strict-Transport-Security', value: 'max-age=63072000; preload', status: 'pass' },
      { name: 'Content-Security-Policy', value: "default-src 'self'", status: 'pass' },
      { name: 'X-Content-Type-Options', value: 'nosniff', status: 'pass' },
      { name: 'Referrer-Policy', value: 'no-referrer', status: 'pass' },
    ],
  },
]

export function findFakeScan(id: string): FakeScan | undefined {
  return fakeScans.find((scan) => scan.id === id)
}
