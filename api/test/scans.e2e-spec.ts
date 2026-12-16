import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { hashPassword } from '../src/auth/password.js'
import { parseEnv } from '../src/config/env.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { ScannerService } from '../src/scanner/scanner.service.js'
import { ScanTargetError } from '../src/scanner/ssrf-guard.js'

if (existsSync('.env')) process.loadEnvFile('.env')

const TEST_DOMAIN = '@e2e.test'
const PASSWORD = 'correct horse battery staple'

let app: INestApplication
let server: App
let prisma: PrismaService
let scanner: ScannerService

beforeEach(async () => {
  app = await createApp(parseEnv(process.env))
  await app.init()
  server = app.getHttpServer() as App
  prisma = app.get(PrismaService)
  scanner = app.get(ScannerService)
})

afterEach(async () => {
  vi.restoreAllMocks()
  // Deleting the users also deletes their scans and sessions (onDelete: Cascade)
  await prisma.user.deleteMany({ where: { email: { endsWith: TEST_DOMAIN } } })
  await app.close()
})

async function signIn() {
  const email = `${randomUUID()}${TEST_DOMAIN}`
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(PASSWORD), role: 'MEMBER' },
  })
  const response = await request(server)
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200)
  const setCookie = response.get('Set-Cookie')?.find((cookie) => cookie.startsWith('sid=')) ?? ''
  return {
    userId: user.id,
    cookie: setCookie.split(';')[0] ?? '',
    csrfToken: (response.body as { csrfToken: string }).csrfToken,
  }
}

type Session = Awaited<ReturnType<typeof signIn>>

function postScan(session: Session, body: object) {
  return request(server)
    .post('/api/scans')
    .set('Cookie', session.cookie)
    .set('X-CSRF-Token', session.csrfToken)
    .send(body)
}

// Replaces only the network call. The SSRF rules are not involved here; they have their own tests.
function fakeSiteHeaders() {
  return vi.spyOn(scanner, 'fetchHeaders').mockResolvedValue({
    finalUrl: 'https://example.com/',
    status: 200,
    headers: {
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      server: 'nginx/1.18.0',
      'x-powered-by': '<script>alert(1)</script>',
    },
  })
}

describe('POST /api/scans: SSRF guard (real rules, no network)', () => {
  it.each([
    'http://localhost',
    'http://169.254.169.254/computeMetadata/v1/',
    'http://10.0.0.1',
    'http://2130706433',
  ])('refuses %s with 400 "This address is not allowed"', async (url) => {
    const session = await signIn()
    const response = await postScan(session, { url }).expect(400)
    expect(response.body).toEqual({
      statusCode: 400,
      message: 'This address is not allowed',
      error: 'Bad Request',
    })
    expect(await prisma.scan.count({ where: { userId: session.userId } })).toBe(0)
  })

  it('refuses ftp:// and a port like 8080 the same way', async () => {
    const session = await signIn()
    await postScan(session, { url: 'ftp://example.com' }).expect(400)
    await postScan(session, { url: 'http://example.com:8080' }).expect(400)
  })
})

describe('POST /api/scans', () => {
  it('scans, saves and returns the result', async () => {
    fakeSiteHeaders()
    const session = await signIn()
    const response = await postScan(session, { url: 'https://example.com' }).expect(201)

    expect(response.body).toMatchObject({
      id: expect.any(String),
      url: 'https://example.com',
      finalUrl: 'https://example.com/',
      score: 35, // HSTS 20 + nosniff 10 + no cookies 10 − 5 (nginx/1.18.0 shows a version)
      grade: 'F',
    })
    expect(response.body).not.toHaveProperty('userId')
    const saved = await prisma.scan.findUniqueOrThrow({
      where: { id: (response.body as { id: string }).id },
    })
    expect(saved.userId).toBe(session.userId)
  })

  it('answers with fixed messages for a timeout (504) and an unreachable site (502)', async () => {
    const session = await signIn()
    const spy = vi.spyOn(scanner, 'fetchHeaders')

    spy.mockRejectedValueOnce(new ScanTargetError('TIMEOUT', 'secret internal detail'))
    const timeout = await postScan(session, { url: 'https://slow.example' }).expect(504)
    expect(timeout.body).toMatchObject({ message: 'The site did not respond in time' })

    spy.mockRejectedValueOnce(new ScanTargetError('UNREACHABLE', 'ECONNREFUSED 10.1.2.3:443'))
    const unreachable = await postScan(session, { url: 'https://down.example' }).expect(502)
    expect(unreachable.body).toMatchObject({ message: 'The site could not be reached' })
    expect(JSON.stringify(unreachable.body)).not.toContain('10.1.2.3')
  })

  it('needs a session (401) and the CSRF token (403)', async () => {
    await request(server).post('/api/scans').send({ url: 'https://example.com' }).expect(401)
    const session = await signIn()
    await request(server)
      .post('/api/scans')
      .set('Cookie', session.cookie)
      .send({ url: 'https://example.com' })
      .expect(403)
  })

  it('refuses unknown fields and a URL over 2048 characters', async () => {
    const session = await signIn()
    await postScan(session, { url: 'https://example.com', userId: randomUUID() }).expect(400)
    await postScan(session, { url: `https://example.com/${'a'.repeat(2100)}` }).expect(400)
  })

  it('allows 10 scans a minute per user, the 11th gets 429, and other users are unaffected', async () => {
    fakeSiteHeaders()
    const busy = await signIn()
    for (let scan = 1; scan <= 10; scan++) {
      await postScan(busy, { url: 'https://example.com' }).expect(201)
    }
    await postScan(busy, { url: 'https://example.com' }).expect(429)

    const someoneElse = await signIn()
    await postScan(someoneElse, { url: 'https://example.com' }).expect(201)
  })
})

describe('GET /api/scans and /api/scans/:id', () => {
  it('lists only my own scans, newest first, with pagination', async () => {
    fakeSiteHeaders()
    const me = await signIn()
    const other = await signIn()
    for (const url of ['https://one.example', 'https://two.example', 'https://three.example']) {
      await postScan(me, { url }).expect(201)
    }
    await postScan(other, { url: 'https://not-mine.example' }).expect(201)

    const page1 = await request(server)
      .get('/api/scans?pageSize=2')
      .set('Cookie', me.cookie)
      .expect(200)
    expect(page1.body).toMatchObject({ page: 1, pageSize: 2, total: 3 })
    const urls = (page1.body as { items: { url: string }[] }).items.map((item) => item.url)
    expect(urls).toEqual(['https://three.example', 'https://two.example'])

    const page2 = await request(server)
      .get('/api/scans?page=2&pageSize=2')
      .set('Cookie', me.cookie)
      .expect(200)
    expect((page2.body as { items: { url: string }[] }).items.map((item) => item.url)).toEqual([
      'https://one.example',
    ])
  })

  it('returns my scan with its results', async () => {
    fakeSiteHeaders()
    const me = await signIn()
    const created = await postScan(me, { url: 'https://example.com' }).expect(201)
    const id = (created.body as { id: string }).id

    const response = await request(server)
      .get(`/api/scans/${id}`)
      .set('Cookie', me.cookie)
      .expect(200)
    expect((response.body as { results: unknown[] }).results).toHaveLength(8)
  })

  it("answers 404 for another user's scan, exactly like a scan that does not exist", async () => {
    fakeSiteHeaders()
    const owner = await signIn()
    const intruder = await signIn()
    const created = await postScan(owner, { url: 'https://example.com' }).expect(201)
    const id = (created.body as { id: string }).id

    const theirs = await request(server)
      .get(`/api/scans/${id}`)
      .set('Cookie', intruder.cookie)
      .expect(404)
    const missing = await request(server)
      .get(`/api/scans/${randomUUID()}`)
      .set('Cookie', intruder.cookie)
      .expect(404)
    const malformed = await request(server)
      .get('/api/scans/not-a-uuid')
      .set('Cookie', intruder.cookie)
      .expect(404)
    expect(theirs.body).toEqual(missing.body)
    expect(malformed.body).toEqual(missing.body)
  })

  it('needs a session', async () => {
    await request(server).get('/api/scans').expect(401)
    await request(server).get(`/api/scans/${randomUUID()}`).expect(401)
  })
})
