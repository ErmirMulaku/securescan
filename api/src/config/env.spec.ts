import { parseEnv } from './env.js'

const validEnv = {
  DATABASE_URL: 'postgresql://user:s3cret-pw@localhost:5432/db',
  PORT: '3000',
}

describe('parseEnv', () => {
  it('returns typed values for a valid environment', () => {
    expect(parseEnv(validEnv)).toEqual({
      DATABASE_URL: validEnv.DATABASE_URL,
      PORT: 3000,
      HOST: '127.0.0.1',
    })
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
})
