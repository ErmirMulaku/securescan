import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { hashPassword } from '../src/auth/password.js'
import { type Env, parseEnv } from '../src/config/env.js'
import { PrismaService } from '../src/prisma/prisma.service.js'

if (existsSync('.env')) process.loadEnvFile('.env')

const PASSWORD = 'correct horse battery staple'

let app: INestApplication
let server: App
let prisma: PrismaService

async function start(overrides: Partial<Env> = {}) {
  app = await createApp({ ...parseEnv(process.env), ...overrides })
  await app.init()
  server = app.getHttpServer() as App
  prisma = app.get(PrismaService)
}

afterEach(async () => {
  await prisma.auditLog.deleteMany()
  await prisma.user.deleteMany({ where: { email: { endsWith: '@e2e.test' } } })
  await app.close()
})

async function signIn(role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
  const email = `${randomUUID()}@e2e.test`
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(PASSWORD), role },
  })
  const response = await request(server)
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200)
  const cookie =
    (response.get('Set-Cookie')?.find((c) => c.startsWith('sid=')) ?? '').split(';')[0] ?? ''
  return { id: user.id, cookie, csrfToken: (response.body as { csrfToken: string }).csrfToken }
}

describe('body size limit', () => {
  beforeEach(() => start())

  it('refuses a JSON body over the limit with 413, before it is parsed', async () => {
    const huge = { email: 'a@b.co', password: 'x'.repeat(20 * 1024) }
    await request(server).post('/api/auth/login').send(huge).expect(413)
  })

  it('accepts normal bodies', async () => {
    await request(server)
      .post('/api/auth/login')
      .send({ email: 'nobody@e2e.test', password: 'x' })
      .expect(401)
  })
})

// The prompt asks for a global ValidationPipe with whitelist + forbidNonWhitelisted. This project
// validates with Zod strictObject schemas instead (same effect: unknown fields → 400). This sweep
// proves it holds for every route that reads a body or a query string.
describe('unknown fields are refused everywhere (forbidNonWhitelisted)', () => {
  beforeEach(() => start())

  it('on every JSON body and every query string', async () => {
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    const asAdmin = (call: request.Test) =>
      call.set('Cookie', admin.cookie).set('X-CSRF-Token', admin.csrfToken)

    const extra = { isAdmin: true }
    const cases: [string, request.Test][] = [
      [
        'register',
        request(server)
          .post('/api/auth/register')
          .send({ email: 'x@e2e.test', password: PASSWORD, ...extra }),
      ],
      [
        'login',
        request(server)
          .post('/api/auth/login')
          .send({ email: 'x@e2e.test', password: PASSWORD, ...extra }),
      ],
      [
        'scan',
        asAdmin(request(server).post('/api/scans')).send({ url: 'https://example.com', ...extra }),
      ],
      [
        'role',
        asAdmin(request(server).patch(`/api/admin/users/${member.id}/role`)).send({
          role: 'ADMIN',
          ...extra,
        }),
      ],
      ['scans list', asAdmin(request(server).get('/api/scans?page=1&isAdmin=true'))],
      ['audits list', asAdmin(request(server).get('/api/audits?isAdmin=true'))],
      ['users list', asAdmin(request(server).get('/api/admin/users?isAdmin=true'))],
      ['audit log', asAdmin(request(server).get('/api/admin/audit-log?isAdmin=true'))],
    ]
    for (const [name, call] of cases) {
      const response = await call
      expect({ name, status: response.status }).toEqual({ name, status: 400 })
    }
    // And nothing changed: the member is still a member
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).role).toBe('MEMBER')
  })
})

describe('TRUST_PROXY', () => {
  function login(forwardedFor: string) {
    return request(server)
      .post('/api/auth/login')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email: 'target@e2e.test', password: 'guess' })
  }

  it('off (default): a faked X-Forwarded-For does not get around the login rate limit', async () => {
    await start()
    for (let attempt = 1; attempt <= 5; attempt++) await login(`203.0.113.${attempt}`).expect(401)
    // Six different "client IPs", but they all came from one real connection
    await login('203.0.113.99').expect(429)
  })

  it('off: the audit log records the real connection address, not the header', async () => {
    await start()
    await login('203.0.113.7').expect(401)
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { event: 'LOGIN_FAILURE' } })
    expect(entry.ip).not.toBe('203.0.113.7')
  })

  it('on (behind one proxy): each client IP from the proxy gets its own limit and log entry', async () => {
    await start({ TRUST_PROXY: 1 })
    for (let attempt = 1; attempt <= 5; attempt++) await login('198.51.100.1').expect(401)
    await login('198.51.100.1').expect(429)
    // Another client behind the same proxy is not affected
    await login('198.51.100.2').expect(401)
    const ips = (await prisma.auditLog.findMany({ where: { event: 'LOGIN_FAILURE' } })).map(
      (entry) => entry.ip,
    )
    expect(new Set(ips)).toEqual(new Set(['198.51.100.1', '198.51.100.2']))
  })
})

describe('CLIENT_IP_SOURCE=lambda-url (AWS Lambda behind a Function URL)', () => {
  // What the Lambda Web Adapter adds to every request: the event's requestContext, as AWS sent it
  function requestContext(sourceIp: string): string {
    return JSON.stringify({ http: { method: 'POST', path: '/api/auth/login', sourceIp } })
  }
  function login(sourceIp: string, forwardedFor: string) {
    return request(server)
      .post('/api/auth/login')
      .set('x-amzn-request-context', requestContext(sourceIp))
      .set('X-Forwarded-For', forwardedFor)
      .send({ email: 'target@e2e.test', password: 'guess' })
  }
  const onLambda = {
    CLIENT_IP_SOURCE: 'lambda-url',
    AWS_LAMBDA_RUNTIME_API: '127.0.0.1:9001',
  } as const

  it('a faked X-Forwarded-For does not get around the login rate limit', async () => {
    await start(onLambda)
    // A Function URL passes the client's own X-Forwarded-For through: a new "IP" every time
    for (let attempt = 1; attempt <= 5; attempt++) {
      await login('198.51.100.1', `203.0.113.${attempt}`).expect(401)
    }
    await login('198.51.100.1', '203.0.113.99').expect(429)
    // Another real client is not affected
    await login('198.51.100.2', '203.0.113.99').expect(401)
  })

  it('the audit log records the address AWS saw, not X-Forwarded-For', async () => {
    await start(onLambda)
    await login('198.51.100.7', '203.0.113.7').expect(401)
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { event: 'LOGIN_FAILURE' } })
    expect(entry.ip).toBe('198.51.100.7')
  })
})
