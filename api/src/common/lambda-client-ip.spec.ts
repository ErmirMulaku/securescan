import type { NextFunction, Request, Response } from 'express'
import { lambdaClientIp, sourceIpFromRequestContext } from './lambda-client-ip.js'

describe('sourceIpFromRequestContext', () => {
  it('reads http.sourceIp (Function URL) and identity.sourceIp (REST API)', () => {
    expect(sourceIpFromRequestContext('{"http":{"sourceIp":"198.51.100.1"}}')).toBe('198.51.100.1')
    expect(sourceIpFromRequestContext('{"identity":{"sourceIp":"2001:db8::1"}}')).toBe(
      '2001:db8::1',
    )
  })

  it.each([
    undefined,
    ['{"http":{"sourceIp":"198.51.100.1"}}', '{"http":{"sourceIp":"198.51.100.2"}}'],
    '',
    'not json',
    'null',
    '"198.51.100.1"',
    '{"http":null}',
    '{"http":{"sourceIp":42}}',
    '{"http":{"sourceIp":"198.51.100.1, 203.0.113.9"}}',
    '{"http":{"sourceIp":"evil.example"}}',
  ])('gives undefined for %j', (header) => {
    expect(sourceIpFromRequestContext(header)).toBeUndefined()
  })
})

describe('lambdaClientIp middleware', () => {
  function run(headers: Record<string, string>) {
    // A request whose prototype getter says "the connection address", like Express's
    const req = Object.create({
      get ip() {
        return '127.0.0.1'
      },
    }) as Request
    Object.assign(req, { headers })
    const next = vi.fn<NextFunction>()
    lambdaClientIp(req, {} as Response, next)
    expect(next).toHaveBeenCalledOnce()
    return req.ip
  }

  it('replaces req.ip with the address from the adapter header and ignores X-Forwarded-For', () => {
    expect(
      run({
        'x-amzn-request-context': '{"http":{"sourceIp":"198.51.100.1"}}',
        'x-forwarded-for': '203.0.113.9',
      }),
    ).toBe('198.51.100.1')
  })

  it('without a usable header, req.ip is undefined (never the adapter address or the header)', () => {
    expect(run({ 'x-forwarded-for': '203.0.113.9' })).toBeUndefined()
  })
})
