import { loginSchema, registerSchema } from './auth.schemas.js'

describe('registerSchema', () => {
  it('trims and lower-cases the email', () => {
    const result = registerSchema.parse({ email: '  Ermir@Example.COM ', password: 'a'.repeat(12) })
    expect(result.email).toBe('ermir@example.com')
  })

  it('needs a password of 12 to 256 characters', () => {
    const email = 'ermir@example.com'
    expect(registerSchema.safeParse({ email, password: 'a'.repeat(11) }).success).toBe(false)
    expect(registerSchema.safeParse({ email, password: 'a'.repeat(12) }).success).toBe(true)
    expect(registerSchema.safeParse({ email, password: 'a'.repeat(257) }).success).toBe(false)
  })

  it('refuses a malformed email', () => {
    expect(
      registerSchema.safeParse({ email: 'not-an-email', password: 'a'.repeat(12) }).success,
    ).toBe(false)
  })

  it('refuses unknown fields, so nobody can sign up with "role": "ADMIN"', () => {
    const result = registerSchema.safeParse({
      email: 'ermir@example.com',
      password: 'a'.repeat(12),
      role: 'ADMIN',
    })
    expect(result.success).toBe(false)
  })
})

describe('loginSchema', () => {
  it('accepts any non-empty password, so short wrong passwords still get the generic 401', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true)
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false)
  })
})
