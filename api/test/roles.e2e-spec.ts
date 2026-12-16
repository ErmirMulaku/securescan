import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { ROLE_CHANGE_LOCK } from '../src/admin/admin.service.js'
import { createApp } from '../src/app.factory.js'
import { AuditLogService } from '../src/audit-log/audit-log.service.js'
import { hashPassword } from '../src/auth/password.js'
import { parseEnv } from '../src/config/env.js'
import type { Role } from '../src/generated/prisma/client.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { ScannerService } from '../src/scanner/scanner.service.js'
import { SAMPLE_REPORT } from './fixtures/audit-report.js'

if (existsSync('.env')) process.loadEnvFile('.env')

// This file runs against the separate test database (see vitest.config.e2e.ts), so it may
// delete every user. The "last admin" tests need to know exactly how many admins exist.
const PASSWORD = 'correct horse battery staple'

let app: INestApplication
let server: App
let prisma: PrismaService

beforeEach(async () => {
  app = await createApp(parseEnv(process.env))
  await app.init()
  server = app.getHttpServer() as App
  prisma = app.get(PrismaService)
  await prisma.auditLog.deleteMany()
  await prisma.user.deleteMany()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await prisma.auditLog.deleteMany()
  await prisma.user.deleteMany()
  await app.close()
})

async function signIn(role: Role) {
  const email = `${role.toLowerCase()}-${randomUUID()}@e2e.test`
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(PASSWORD), role },
  })
  const response = await request(server)
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200)
  const setCookie = response.get('Set-Cookie')?.find((cookie) => cookie.startsWith('sid=')) ?? ''
  return {
    id: user.id,
    email,
    cookie: setCookie.split(';')[0] ?? '',
    csrfToken: (response.body as { csrfToken: string }).csrfToken,
  }
}

type Session = Awaited<ReturnType<typeof signIn>>

const get = (session: Session, path: string) =>
  request(server).get(path).set('Cookie', session.cookie)

const send = (session: Session, method: 'post' | 'patch', path: string) =>
  request(server)[method](path).set('Cookie', session.cookie).set('X-CSRF-Token', session.csrfToken)

// Only https://example.com is faked. Every other URL goes through the real SSRF guard, so the
// blocked addresses below are refused for real (they are IP literals: no network needed).
function fakeSite() {
  const scanner = app.get(ScannerService)
  const real = scanner.fetchHeaders.bind(scanner)
  return vi.spyOn(scanner, 'fetchHeaders').mockImplementation((url) =>
    url.startsWith('https://example.com')
      ? Promise.resolve({
          finalUrl: 'https://example.com/',
          status: 200,
          headers: { 'x-content-type-options': 'nosniff' },
        })
      : real(url),
  )
}

async function createScan(session: Session): Promise<string> {
  const response = await send(session, 'post', '/api/scans')
    .send({ url: 'https://example.com' })
    .expect(201)
  return (response.body as { id: string }).id
}

async function uploadReport(session: Session): Promise<string> {
  const response = await send(session, 'post', '/api/audits')
    .attach('report', Buffer.from(JSON.stringify(SAMPLE_REPORT)), 'audit.json')
    .expect(201)
  return (response.body as { id: string }).id
}

describe('ownership (IDOR)', () => {
  it("a member opening another member's scan or report → 404", async () => {
    fakeSite()
    const owner = await signIn('MEMBER')
    const other = await signIn('MEMBER')
    const scanId = await createScan(owner)
    const reportId = await uploadReport(owner)

    await get(other, `/api/scans/${scanId}`).expect(404)
    await get(other, `/api/audits/${reportId}`).expect(404)
    // The viewer cannot either
    const viewer = await signIn('VIEWER')
    await get(viewer, `/api/scans/${scanId}`).expect(404)
  })

  it("an admin may open anyone's scan and report", async () => {
    fakeSite()
    const owner = await signIn('MEMBER')
    const admin = await signIn('ADMIN')
    const scanId = await createScan(owner)
    const reportId = await uploadReport(owner)

    await get(admin, `/api/scans/${scanId}`).expect(200)
    await get(admin, `/api/audits/${reportId}`).expect(200)
  })
})

describe('admin routes', () => {
  const ADMIN_ROUTES = [
    ['get', '/api/admin/users'],
    ['get', '/api/admin/audit-log'],
    ['patch', `/api/admin/users/${randomUUID()}/role`],
  ] as const

  it.each(['MEMBER', 'VIEWER'] as const)(
    'a %s calling any /api/admin/* route → 403',
    async (role) => {
      const session = await signIn(role)
      for (const [method, path] of ADMIN_ROUTES) {
        const call =
          method === 'get'
            ? get(session, path)
            : send(session, 'patch', path).send({ role: 'ADMIN' })
        const response = await call.expect(403)
        expect(response.body).toMatchObject({ message: 'You do not have access to this' })
      }
      // The member is still a member: nothing changed
      expect((await prisma.user.findUniqueOrThrow({ where: { id: session.id } })).role).toBe(role)
    },
  )

  it('without a session → 401', async () => {
    await request(server).get('/api/admin/users').expect(401)
  })

  it('an admin lists users, without password hashes', async () => {
    const admin = await signIn('ADMIN')
    await signIn('MEMBER')
    const response = await get(admin, '/api/admin/users').expect(200)
    expect(response.body).toMatchObject({ total: 2 })
    expect(JSON.stringify(response.body)).not.toContain('argon2')
    expect(JSON.stringify(response.body)).not.toContain('passwordHash')
  })
})

describe('PATCH /api/admin/users/:id/role', () => {
  it("an admin changes a member's role, and it is logged", async () => {
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    const response = await send(admin, 'patch', `/api/admin/users/${member.id}/role`)
      .send({ role: 'ADMIN' })
      .expect(200)
    expect(response.body).toEqual({ id: member.id, email: member.email, role: 'ADMIN' })

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { event: 'ROLE_CHANGED' } })
    expect(entry).toMatchObject({
      actorId: admin.id,
      details: { userId: member.id, email: member.email, from: 'MEMBER', to: 'ADMIN' },
    })
  })

  it('an admin changing their own role → 400', async () => {
    const admin = await signIn('ADMIN')
    await signIn('ADMIN') // a second admin exists, so this is not about "the last admin"
    const response = await send(admin, 'patch', `/api/admin/users/${admin.id}/role`)
      .send({ role: 'MEMBER' })
      .expect(400)
    expect(response.body).toMatchObject({ message: 'You cannot change your own role' })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe('ADMIN')
  })

  it('demoting the last admin → 400 (two admins demoting each other at once)', async () => {
    const first = await signIn('ADMIN')
    const second = await signIn('ADMIN')

    // Hold the role-change lock, fire both requests, wait until both are queued on the lock,
    // then let them through. They now run one after the other, like a real race, but every time.
    let release: () => void = () => {}
    const held = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`
        await new Promise<void>((resolve) => (release = resolve))
      },
      { timeout: 15_000 },
    )
    const requests = Promise.all([
      send(first, 'patch', `/api/admin/users/${second.id}/role`).send({ role: 'MEMBER' }),
      send(second, 'patch', `/api/admin/users/${first.id}/role`).send({ role: 'MEMBER' }),
    ])
    await vi.waitFor(
      async () => {
        const [row] = await prisma.$queryRaw<{ waiting: bigint }[]>`
          SELECT count(*) AS waiting FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`
        expect(Number(row?.waiting)).toBe(2)
      },
      { timeout: 10_000, interval: 50 },
    )
    release()
    await held
    const responses = await requests

    expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 400])
    const refused = responses.find((response) => response.status === 400)
    expect(refused?.body).toMatchObject({ message: 'The last admin cannot be demoted' })
    expect(await prisma.user.count({ where: { role: 'ADMIN' } })).toBe(1)
  })

  it('a demoted admin loses admin access on their very next request', async () => {
    const boss = await signIn('ADMIN')
    const other = await signIn('ADMIN')
    await get(other, '/api/admin/users').expect(200)
    await send(boss, 'patch', `/api/admin/users/${other.id}/role`)
      .send({ role: 'MEMBER' })
      .expect(200)
    // Same session cookie, no new login: the role is read from the database on every request
    await get(other, '/api/admin/users').expect(403)
  })

  it('refuses an unknown role, unknown fields and an unknown user', async () => {
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    await send(admin, 'patch', `/api/admin/users/${member.id}/role`)
      .send({ role: 'OWNER' })
      .expect(400)
    await send(admin, 'patch', `/api/admin/users/${member.id}/role`)
      .send({ role: 'ADMIN', email: 'x@y.z' })
      .expect(400)
    await send(admin, 'patch', `/api/admin/users/${randomUUID()}/role`)
      .send({ role: 'ADMIN' })
      .expect(404)
  })
})

describe('viewer limits', () => {
  it("the viewer's 4th scan of the day → 429; yesterday's scans do not count", async () => {
    fakeSite()
    const viewer = await signIn('VIEWER')
    // Sample scans from earlier days, like the seed creates
    await prisma.scan.create({
      data: {
        userId: viewer.id,
        url: 'https://old.example',
        finalUrl: 'https://old.example',
        score: 50,
        grade: 'D',
        results: [],
        createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      },
    })

    await get(viewer, '/api/scans/quota').expect(200, { dailyLimit: 3, usedToday: 0, remaining: 3 })
    for (let scan = 1; scan <= 3; scan++) await createScan(viewer)
    await get(viewer, '/api/scans/quota').expect(200, { dailyLimit: 3, usedToday: 3, remaining: 0 })

    const fourth = await send(viewer, 'post', '/api/scans')
      .send({ url: 'https://example.com' })
      .expect(429)
    expect(fourth.body).toMatchObject({
      message: 'The demo account can run 3 scans a day. Try again tomorrow.',
    })
  })

  it('members have no daily limit', async () => {
    const member = await signIn('MEMBER')
    await get(member, '/api/scans/quota').expect(200, {
      dailyLimit: null,
      usedToday: 0,
      remaining: null,
    })
  })

  it('a viewer upload → 403, before the file is read', async () => {
    const viewer = await signIn('VIEWER')
    await send(viewer, 'post', '/api/audits')
      .attach('report', Buffer.from(JSON.stringify(SAMPLE_REPORT)), 'audit.json')
      .expect(403)
    expect(await prisma.auditReport.count()).toBe(0)
  })
})

describe('audit log', () => {
  it('a failed login creates a LOGIN_FAILURE entry with the typed email and no password', async () => {
    const member = await signIn('MEMBER')
    const typedPassword = 'Wr0ng-Passw0rd-Unique-7319'
    await request(server)
      .post('/api/auth/login')
      .send({ email: member.email.toUpperCase(), password: typedPassword })
      .expect(401)

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { event: 'LOGIN_FAILURE' } })
    expect(entry).toMatchObject({ actorId: null, details: { email: member.email } })
    expect(entry.ip).toEqual(expect.any(String))
    expect(JSON.stringify(entry)).not.toContain(typedPassword)
  })

  it('never stores passwords, tokens, session ids or cookies, for any event', async () => {
    fakeSite()
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    await request(server)
      .post('/api/auth/login')
      .send({ email: member.email, password: 'nope-nope-nope' })
    await createScan(member)
    await send(member, 'post', '/api/scans')
      .send({ url: 'http://user:hunter2@10.0.0.1/?token=abc' })
      .expect(400)
    await uploadReport(member)
    await send(admin, 'patch', `/api/admin/users/${member.id}/role`)
      .send({ role: 'VIEWER' })
      .expect(200)
    await send(admin, 'post', '/api/auth/logout').expect(204)

    const everything = JSON.stringify(await prisma.auditLog.findMany())
    const sessionTokens = [admin, member].map((session) => session.cookie.slice('sid='.length))
    for (const secret of [
      PASSWORD,
      'nope-nope-nope',
      'hunter2',
      'token=abc',
      admin.csrfToken,
      ...sessionTokens,
    ]) {
      expect(everything).not.toContain(secret)
    }
    expect(everything).not.toMatch(/password|cookie|sid=/i)
  })

  it('records each event type', async () => {
    fakeSite()
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    await request(server)
      .post('/api/auth/login')
      .send({ email: member.email, password: 'wrong-password' })
    await request(server)
      .post('/api/auth/register')
      .send({ email: `new-${randomUUID()}@e2e.test`, password: PASSWORD })
      .expect(201)
    await createScan(member)
    await send(member, 'post', '/api/scans').send({ url: 'http://169.254.169.254' }).expect(400)
    await uploadReport(member)
    await send(admin, 'patch', `/api/admin/users/${member.id}/role`)
      .send({ role: 'ADMIN' })
      .expect(200)
    await send(member, 'post', '/api/auth/logout').expect(204)

    const events = new Set((await prisma.auditLog.findMany()).map((entry) => entry.event))
    expect([...events].sort()).toEqual(
      [
        'AUDIT_UPLOADED',
        'LOGIN_FAILURE',
        'LOGIN_SUCCESS',
        'LOGOUT',
        'REGISTER',
        'ROLE_CHANGED',
        'SCAN_BLOCKED',
        'SCAN_CREATED',
      ].sort(),
    )
    const blocked = await prisma.auditLog.findFirstOrThrow({ where: { event: 'SCAN_BLOCKED' } })
    expect(blocked.details).toEqual({ url: 'http://169.254.169.254/', reason: 'NOT_ALLOWED' })
  })

  it('admins read it newest first and can filter by event; nobody else can read it', async () => {
    const admin = await signIn('ADMIN')
    const member = await signIn('MEMBER')
    await request(server)
      .post('/api/auth/login')
      .send({ email: member.email, password: 'wrong-password' })

    const all = await get(admin, '/api/admin/audit-log').expect(200)
    const items = (all.body as { items: { event: string; at: string }[] }).items
    expect(items[0]?.event).toBe('LOGIN_FAILURE')
    const times = items.map((item) => item.at)
    expect(times).toEqual(times.toSorted((a, b) => b.localeCompare(a)))

    const failures = await get(admin, '/api/admin/audit-log?event=LOGIN_FAILURE').expect(200)
    expect(failures.body).toMatchObject({ total: 1 })
    const successes = await get(admin, '/api/admin/audit-log?event=LOGIN_SUCCESS').expect(200)
    expect(successes.body).toMatchObject({ total: 2 })
    expect(
      (successes.body as { items: { actorEmail: string }[] }).items
        .map((item) => item.actorEmail)
        .sort(),
    ).toEqual([admin.email, member.email].sort())

    await get(admin, '/api/admin/audit-log?event=NOT_AN_EVENT').expect(400)
    await get(member, '/api/admin/audit-log').expect(403)
  })

  it('deletes entries older than 90 days and keeps the rest', async () => {
    const DAY = 24 * 60 * 60 * 1000
    await prisma.auditLog.createMany({
      data: [
        { event: 'LOGOUT', at: new Date(Date.now() - 91 * DAY) },
        { event: 'LOGOUT', at: new Date(Date.now() - 89 * DAY) },
        { event: 'LOGOUT', at: new Date() },
      ],
    })
    expect(await app.get(AuditLogService).deleteExpired()).toBe(1)
    expect(await prisma.auditLog.count()).toBe(2)
  })

  it('keeps the history when the user is deleted', async () => {
    const member = await signIn('MEMBER')
    await prisma.user.delete({ where: { id: member.id } })
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { event: 'LOGIN_SUCCESS' } })
    expect(entry.actorId).toBeNull()
  })
})
