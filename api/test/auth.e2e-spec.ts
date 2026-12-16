import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { hashPassword } from '../src/auth/password.js'
import { hashToken } from '../src/auth/session-token.js'
import { parseEnv, type Env } from '../src/config/env.js'
import type { Role } from '../src/generated/prisma/client.js'
import { PrismaService } from '../src/prisma/prisma.service.js'

if (existsSync('.env')) process.loadEnvFile('.env')

// Every account made here ends in @e2e.test and is deleted after each test
const TEST_DOMAIN = '@e2e.test'
const PASSWORD = 'correct horse battery staple'
const SECRET = parseEnv(process.env).SESSION_SECRET

let app: INestApplication
let server: App
let prisma: PrismaService

// A fresh app per test: the rate-limit counters live in memory, so tests cannot affect each other
async function startApp(overrides: Partial<Env> = {}) {
  app = await createApp({ ...parseEnv(process.env), ...overrides })
  await app.init()
  server = app.getHttpServer() as App
  prisma = app.get(PrismaService)
}

beforeEach(async () => {
  await startApp()
})

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: TEST_DOMAIN } } })
  await app.close()
})

// Created straight in the database, so the register rate limit does not get in the way
async function createUser(role: Role = 'MEMBER') {
  const email = `${randomUUID()}${TEST_DOMAIN}`
  await prisma.user.create({ data: { email, passwordHash: await hashPassword(PASSWORD), role } })
  return email
}

function login(email: string, password = PASSWORD) {
  return request(server).post('/api/auth/login').send({ email, password })
}

function sidCookie(response: request.Response): string {
  const cookies = response.get('Set-Cookie') ?? []
  const sid = cookies.find((cookie) => cookie.startsWith('sid='))
  if (!sid) throw new Error('No sid cookie was set')
  return sid
}

// "sid=abc; Path=/; HttpOnly" → "sid=abc", the part a browser sends back
function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? ''
}

async function signIn(role: Role = 'MEMBER') {
  const email = await createUser(role)
  const response = await login(email).expect(200)
  const cookie = cookiePair(sidCookie(response))
  const csrfToken = (response.body as { csrfToken: string }).csrfToken
  return { email, cookie, csrfToken, token: cookie.slice('sid='.length) }
}

describe('POST /api/auth/login', () => {
  it('sets the sid cookie with HttpOnly, SameSite=Lax, Path=/ and an 8-hour max age', async () => {
    const email = await createUser()
    const response = await login(email).expect(200)

    const cookie = sidCookie(response)
    expect(cookie).toMatch(/; HttpOnly/)
    expect(cookie).toMatch(/; SameSite=Lax/)
    expect(cookie).toMatch(/; Path=\//)
    expect(cookie).toMatch(/; Max-Age=28800/)
    // api/.env has COOKIE_SECURE=false for plain-http development
    expect(cookie).not.toMatch(/; Secure/)
  })

  it('adds Secure when COOKIE_SECURE is true (production)', async () => {
    await app.close()
    await startApp({ COOKIE_SECURE: true })
    const email = await createUser()
    const response = await login(email).expect(200)
    expect(sidCookie(response)).toMatch(/; Secure/)
  })

  it('returns the user and a CSRF token, never the password hash', async () => {
    const email = await createUser()
    const response = await login(email).expect(200)
    expect(response.body).toEqual({
      user: { id: expect.any(String), email, role: 'MEMBER' },
      csrfToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    })
    expect(JSON.stringify(response.body)).not.toContain('argon2')
  })

  it('stores only the SHA-256 of the session token, never the token itself', async () => {
    const { token, email } = await signIn()
    const sessions = await prisma.session.findMany({ where: { user: { email } } })
    expect(sessions).toHaveLength(1)
    expect(sessions[0]?.tokenHash).toBe(hashToken(token, SECRET))
    expect(JSON.stringify(sessions)).not.toContain(token)
  })

  it('gives the same 401 body for a wrong email and a wrong password', async () => {
    const email = await createUser()
    const wrongEmail = await login(`nobody-${randomUUID()}${TEST_DOMAIN}`).expect(401)
    const wrongPassword = await login(email, 'not the password').expect(401)

    expect(wrongEmail.body).toEqual(wrongPassword.body)
    expect(wrongEmail.body).toMatchObject({ message: 'Email or password is wrong' })
    expect(wrongEmail.get('Set-Cookie')).toBeUndefined()
  })

  it('accepts the email in any case', async () => {
    const email = await createUser()
    await login(email.toUpperCase()).expect(200)
  })

  it('answers 429 to the 6th attempt in a minute, even with the right password', async () => {
    const email = await createUser()
    for (let attempt = 1; attempt <= 5; attempt++) {
      await login(email, 'wrong password').expect(401)
    }
    const sixth = await login(email).expect(429)
    expect(sixth.body).toMatchObject({ message: 'Too many attempts. Try again later.' })
  })

  it('gives a new token on every login (no session fixation)', async () => {
    const email = await createUser()
    const first = cookiePair(sidCookie(await login(email).expect(200)))
    const second = cookiePair(sidCookie(await login(email).expect(200)))
    expect(second).not.toBe(first)
  })

  it('throws away the session the browser already carried when logging in again', async () => {
    const { email, cookie: oldCookie } = await signIn()
    await request(server)
      .post('/api/auth/login')
      .set('Cookie', oldCookie)
      .send({ email, password: PASSWORD })
      .expect(200)
    await request(server).get('/api/auth/me').set('Cookie', oldCookie).expect(401)
  })

  it('refuses an HTML-form body (blocks login CSRF from another site)', async () => {
    const email = await createUser()
    await request(server)
      .post('/api/auth/login')
      .type('form')
      .send({ email, password: PASSWORD })
      .expect(400)
  })

  it('refuses unknown fields', async () => {
    const email = await createUser()
    await request(server)
      .post('/api/auth/login')
      .send({ email, password: PASSWORD, remember: true })
      .expect(400)
  })
})

describe('POST /api/auth/register', () => {
  function register(body: object) {
    return request(server).post('/api/auth/register').send(body)
  }

  it('creates a MEMBER with a lower-cased email', async () => {
    const email = `New-${randomUUID()}${TEST_DOMAIN}`
    const response = await register({ email, password: PASSWORD }).expect(201)
    expect(response.body).toEqual({
      id: expect.any(String),
      email: email.toLowerCase(),
      role: 'MEMBER',
    })

    const saved = await prisma.user.findUniqueOrThrow({ where: { email: email.toLowerCase() } })
    expect(saved.passwordHash).toMatch(/^\$argon2id\$/)
  })

  it('refuses a password shorter than 12 characters and does not echo it back', async () => {
    const response = await register({
      email: `${randomUUID()}${TEST_DOMAIN}`,
      password: 'short-pw',
    }).expect(400)
    expect(response.body).toMatchObject({
      errors: [{ field: 'password', message: 'Password must be at least 12 characters' }],
    })
    expect(JSON.stringify(response.body)).not.toContain('short-pw')
  })

  it('refuses "role": "ADMIN" in the body and creates nothing', async () => {
    const email = `${randomUUID()}${TEST_DOMAIN}`
    await register({ email, password: PASSWORD, role: 'ADMIN' }).expect(400)
    expect(await prisma.user.count({ where: { email } })).toBe(0)
  })

  it('answers 409 for an email that already has an account', async () => {
    const email = await createUser()
    await register({ email, password: PASSWORD }).expect(409)
  })

  it('answers 429 to the 4th registration in an hour', async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await register({ email: `${randomUUID()}${TEST_DOMAIN}`, password: PASSWORD }).expect(201)
    }
    await register({ email: `${randomUUID()}${TEST_DOMAIN}`, password: PASSWORD }).expect(429)
  })
})

describe('GET /api/auth/me', () => {
  it('answers 401 without a cookie', async () => {
    const response = await request(server).get('/api/auth/me').expect(401)
    expect(response.body).toMatchObject({ message: 'Not signed in' })
  })

  it('answers 401 for a made-up cookie', async () => {
    await request(server).get('/api/auth/me').set('Cookie', 'sid=made-up-value').expect(401)
  })

  it('returns the user and the CSRF token for a valid cookie', async () => {
    const { cookie, email, csrfToken } = await signIn('ADMIN')
    const response = await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)
    expect(response.body).toEqual({
      user: { id: expect.any(String), email, role: 'ADMIN' },
      csrfToken,
    })
  })

  it('tells browsers not to cache the answer', async () => {
    const { cookie } = await signIn()
    const response = await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)
    expect(response.get('Cache-Control')).toBe('no-store')
  })
})

describe('POST /api/auth/logout (CSRF)', () => {
  it('answers 403 without the X-CSRF-Token header, and the session keeps working', async () => {
    const { cookie } = await signIn()
    const response = await request(server)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .expect(403)
    expect(response.body).toMatchObject({ message: 'Missing or wrong CSRF token' })
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)
  })

  it('answers 403 with a wrong token', async () => {
    const { cookie } = await signIn()
    await request(server)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'not-the-token')
      .expect(403)
  })

  it('answers 403 with the CSRF token of a different session', async () => {
    const me = await signIn()
    const someoneElse = await signIn()
    await request(server)
      .post('/api/auth/logout')
      .set('Cookie', me.cookie)
      .set('X-CSRF-Token', someoneElse.csrfToken)
      .expect(403)
  })

  it('logs out with the right token: clears the cookie, and the old cookie no longer works', async () => {
    const { cookie, csrfToken, token } = await signIn()
    const response = await request(server)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken)
      .expect(204)

    expect(sidCookie(response)).toMatch(/^sid=;.*Expires=Thu, 01 Jan 1970/)
    expect(await prisma.session.count({ where: { tokenHash: hashToken(token, SECRET) } })).toBe(0)
    // Someone who copied the cookie before logout cannot use it either
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(401)
  })
})

describe('session lifetime', () => {
  const MINUTE = 60_000

  async function setSessionTimes(token: string, data: { lastSeenAt?: Date; expiresAt?: Date }) {
    await prisma.session.update({ where: { tokenHash: hashToken(token, SECRET) }, data })
  }

  it('refuses a session past its 8-hour expiry and deletes it', async () => {
    const { cookie, token } = await signIn()
    await setSessionTimes(token, { expiresAt: new Date(Date.now() - 1000) })

    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(401)
    expect(await prisma.session.count({ where: { tokenHash: hashToken(token, SECRET) } })).toBe(0)
  })

  it('refuses a session unused for 30 minutes', async () => {
    const { cookie, token } = await signIn()
    await setSessionTimes(token, { lastSeenAt: new Date(Date.now() - 31 * MINUTE) })
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(401)
  })

  it('updates lastSeenAt at most once a minute', async () => {
    const { cookie, token } = await signIn()
    const where = { tokenHash: hashToken(token, SECRET) }

    const recent = new Date(Date.now() - 30_000)
    await setSessionTimes(token, { lastSeenAt: recent })
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)
    expect((await prisma.session.findUniqueOrThrow({ where })).lastSeenAt).toEqual(recent)

    const older = new Date(Date.now() - 2 * MINUTE)
    await setSessionTimes(token, { lastSeenAt: older })
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)
    expect(
      (await prisma.session.findUniqueOrThrow({ where })).lastSeenAt.getTime(),
    ).toBeGreaterThan(older.getTime())
  })
})

describe('SESSION_SECRET rotation', () => {
  it('signs everyone out: an old cookie is refused once the secret changes', async () => {
    const { cookie } = await signIn()
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(200)

    await app.close()
    await startApp({ SESSION_SECRET: `${SECRET}-rotated` })
    await request(server).get('/api/auth/me').set('Cookie', cookie).expect(401)
  })
})
