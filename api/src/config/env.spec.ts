import { parseEnv } from './env.js'

const validEnv = {
  DATABASE_URL: 'postgresql://user:s3cret-pw@localhost:5432/db',
  PORT: '3000',
  SESSION_SECRET: 'a-test-secret-that-is-at-least-32-chars',
}

describe('parseEnv', () => {
  it('returns typed values for a valid environment', () => {
    expect(parseEnv(validEnv)).toEqual({
      DATABASE_URL: validEnv.DATABASE_URL,
      PORT: 3000,
      SESSION_SECRET: validEnv.SESSION_SECRET,
      HOST: '127.0.0.1',
      COOKIE_SECURE: true,
      NODE_ENV: 'development',
      TRUST_PROXY: false,
      CLIENT_IP_SOURCE: 'connection',
    })
  })

  it('accepts CLIENT_IP_SOURCE=lambda-url only on AWS Lambda, and only without TRUST_PROXY', () => {
    const onLambda = { ...validEnv, AWS_LAMBDA_RUNTIME_API: '127.0.0.1:9001' }
    expect(parseEnv({ ...onLambda, CLIENT_IP_SOURCE: 'lambda-url' }).CLIENT_IP_SOURCE).toBe(
      'lambda-url',
    )
    // Outside Lambda nothing sits in front to overwrite the header: any client could fake it
    expect(() => parseEnv({ ...validEnv, CLIENT_IP_SOURCE: 'lambda-url' })).toThrow(
      /CLIENT_IP_SOURCE: lambda-url only works on AWS Lambda/,
    )
    expect(() =>
      parseEnv({ ...onLambda, CLIENT_IP_SOURCE: 'lambda-url', TRUST_PROXY: '1' }),
    ).toThrow(/TRUST_PROXY: Must be false when CLIENT_IP_SOURCE=lambda-url/)
    expect(() => parseEnv({ ...validEnv, CLIENT_IP_SOURCE: 'x-forwarded-for' })).toThrow(
      /CLIENT_IP_SOURCE/,
    )
  })

  it('reads NODE_ENV and refuses unknown values', () => {
    expect(parseEnv({ ...validEnv, NODE_ENV: 'production' }).NODE_ENV).toBe('production')
    expect(() => parseEnv({ ...validEnv, NODE_ENV: 'prod' })).toThrow(/NODE_ENV/)
  })

  it('reads TRUST_PROXY as "false" or a small number of proxy hops, nothing else', () => {
    expect(parseEnv({ ...validEnv, TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(false)
    expect(parseEnv({ ...validEnv, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1)
    // "true" would trust every X-Forwarded-For hop: any client could pick its own IP
    for (const bad of ['true', '0', '-1', '100', 'loopback']) {
      expect(() => parseEnv({ ...validEnv, TRUST_PROXY: bad })).toThrow(/TRUST_PROXY/)
    }
  })

  it('reads COOKIE_SECURE=false for local development', () => {
    expect(parseEnv({ ...validEnv, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false)
  })

  it('refuses a COOKIE_SECURE that is not a yes/no value', () => {
    expect(() => parseEnv({ ...validEnv, COOKIE_SECURE: 'maybe' })).toThrow(/COOKIE_SECURE/)
  })

  it('accepts an explicit HOST such as 0.0.0.0 for production', () => {
    expect(parseEnv({ ...validEnv, HOST: '0.0.0.0' }).HOST).toBe('0.0.0.0')
  })

  it('refuses a HOST that is not an IP address', () => {
    expect(() => parseEnv({ ...validEnv, HOST: 'example.com' })).toThrow(/HOST/)
    expect(() => parseEnv({ ...validEnv, HOST: '' })).toThrow(/HOST/)
  })

  it('refuses a missing DATABASE_URL', () => {
    expect(() => parseEnv({ PORT: '3000' })).toThrow(/DATABASE_URL/)
  })

  it('refuses a missing PORT', () => {
    expect(() => parseEnv({ DATABASE_URL: validEnv.DATABASE_URL })).toThrow(/PORT/)
  })

  it('refuses a URL that is not PostgreSQL', () => {
    expect(() => parseEnv({ ...validEnv, DATABASE_URL: 'mysql://user:pw@localhost/db' })).toThrow(
      /DATABASE_URL/,
    )
  })

  it('refuses a port that is not a valid number', () => {
    expect(() => parseEnv({ ...validEnv, PORT: 'abc' })).toThrow(/PORT/)
    expect(() => parseEnv({ ...validEnv, PORT: '70000' })).toThrow(/PORT/)
  })

  it('never puts the password in the error message', () => {
    expect(() => parseEnv({ DATABASE_URL: 'mysql://user:s3cret-pw@localhost/db' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret-pw') }),
    )
  })

  it('refuses a missing or short SESSION_SECRET, without printing it', () => {
    const { SESSION_SECRET: _omit, ...rest } = validEnv
    expect(() => parseEnv(rest)).toThrow(/SESSION_SECRET/)
    expect(() => parseEnv({ ...validEnv, SESSION_SECRET: 'short-secret-value' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('short-secret-value') }),
    )
  })
})
