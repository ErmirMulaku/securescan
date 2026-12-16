import { startOfUtcDay } from './scans.service.js'

describe('startOfUtcDay', () => {
  it('is midnight UTC of the same UTC day', () => {
    expect(startOfUtcDay(new Date('2026-12-16T23:59:59Z')).toISOString()).toBe(
      '2026-12-16T00:00:00.000Z',
    )
    expect(startOfUtcDay(new Date('2026-12-17T00:00:00Z')).toISOString()).toBe(
      '2026-12-17T00:00:00.000Z',
    )
  })
})
