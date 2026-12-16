import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { hashPassword } from '../src/auth/password.js'
import { parseEnv } from '../src/config/env.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { auditReport, SAMPLE_REPORT, vulnerability } from './fixtures/audit-report.js'

if (existsSync('.env')) process.loadEnvFile('.env')

const TEST_DOMAIN = '@e2e.test'
const PASSWORD = 'correct horse battery staple'
const VALID = Buffer.from(JSON.stringify(SAMPLE_REPORT))

let app: INestApplication
let server: App
let prisma: PrismaService

beforeEach(async () => {
  app = await createApp(parseEnv(process.env))
  await app.init()
  server = app.getHttpServer() as App
  prisma = app.get(PrismaService)
})

afterEach(async () => {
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

function upload(session: Session, content: Buffer, fileName = 'audit.json') {
  return request(server)
    .post('/api/audits')
    .set('Cookie', session.cookie)
    .set('X-CSRF-Token', session.csrfToken)
    .attach('report', content, fileName)
}

describe('POST /api/audits', () => {
  it('a valid report → 201 with the summary', async () => {
    const session = await signIn()
    const response = await upload(session, VALID).expect(201)
    expect(response.body).toMatchObject({
      id: expect.any(String),
      fileName: 'audit.json',
      counts: { info: 0, low: 1, moderate: 0, high: 1, critical: 1, total: 3 },
    })
    expect((response.body as { packages: unknown[] }).packages).toHaveLength(3)
  })

  it('saves only the summary, never the raw file', async () => {
    const session = await signIn()
    const created = await upload(session, VALID).expect(201)
    const row = await prisma.auditReport.findUniqueOrThrow({
      where: { id: (created.body as { id: string }).id },
    })
    const saved = JSON.stringify(row)
    // Advisory details, dependency trees and paths from the file are gone
    for (const dropped of ['via', 'nodes', 'advisories', 'GHSA', 'node_modules/']) {
      expect(saved).not.toContain(dropped)
    }
  })

  it('a 5 MB file → 413', async () => {
    const session = await signIn()
    const fiveMegabytes = Buffer.alloc(5 * 1024 * 1024, ' ')
    const response = await upload(session, fiveMegabytes).expect(413)
    expect(response.body).toMatchObject({ statusCode: 413 })
    expect(await prisma.auditReport.count({ where: { userId: session.userId } })).toBe(0)
  })

  it('invalid JSON → 400', async () => {
    const session = await signIn()
    const response = await upload(session, Buffer.from('{"auditReportVersion": 2,')).expect(400)
    expect(response.body).toMatchObject({ message: 'The file is not valid JSON' })
  })

  it('a .js file renamed to .json → 400', async () => {
    const session = await signIn()
    const script = Buffer.from(
      "const fs = require('fs')\nmodule.exports = () => fs.readFileSync('/etc/passwd')\n",
    )
    await upload(session, script, 'audit.json').expect(400)
  })

  it('valid JSON with the wrong shape → 400, without echoing the file', async () => {
    const session = await signIn()
    const wrong = Buffer.from(
      JSON.stringify({ auditReportVersion: 1, advisories: { secret: 'leak-me' } }),
    )
    const response = await upload(session, wrong).expect(400)
    expect(response.body).toMatchObject({
      message: 'The file is not an npm audit --json report (npm 7 or newer)',
    })
    expect(JSON.stringify(response.body)).not.toContain('leak-me')
  })

  it('more than 5000 packages → 400', async () => {
    const session = await signIn()
    const many = auditReport(
      Object.fromEntries(
        Array.from({ length: 5001 }, (_, i) => [
          `p${i}`,
          { ...vulnerability(`p${i}`, 'low'), via: [] },
        ]),
      ),
    )
    const content = Buffer.from(JSON.stringify(many))
    expect(content.length).toBeLessThan(1024 * 1024)
    const response = await upload(session, content).expect(400)
    expect(response.body).toMatchObject({ message: 'The report lists more than 5000 packages' })
  })

  it('no file, a second file, or an extra form field → 400', async () => {
    const session = await signIn()
    const base = () =>
      request(server)
        .post('/api/audits')
        .set('Cookie', session.cookie)
        .set('X-CSRF-Token', session.csrfToken)
    await base().expect(400)
    await base().attach('report', VALID, 'a.json').attach('report', VALID, 'b.json').expect(400)
    await base().field('userId', randomUUID()).attach('report', VALID, 'a.json').expect(400)
    await base().attach('other', VALID, 'a.json').expect(400)
  })

  it('cleans the file name before saving it', async () => {
    const session = await signIn()
    const response = await upload(session, VALID, '../../etc/réport.json').expect(201)
    expect(response.body).toMatchObject({ fileName: 'réport.json' })
  })

  it('needs a session (401) and the CSRF token (403), before the file is read', async () => {
    await request(server).post('/api/audits').attach('report', VALID, 'a.json').expect(401)
    const session = await signIn()
    await request(server)
      .post('/api/audits')
      .set('Cookie', session.cookie)
      .attach('report', VALID, 'a.json')
      .expect(403)
  })

  it('allows 5 uploads a minute per user; the 6th gets 429', async () => {
    const session = await signIn()
    for (let attempt = 1; attempt <= 5; attempt++) {
      await upload(session, VALID).expect(201)
    }
    await upload(session, VALID).expect(429)
  })
})

describe('GET /api/audits and /api/audits/:id', () => {
  it('lists only my own reports, newest first, without the package lists', async () => {
    const me = await signIn()
    const other = await signIn()
    await upload(me, VALID, 'first.json').expect(201)
    await upload(me, VALID, 'second.json').expect(201)
    await upload(other, VALID, 'not-mine.json').expect(201)

    const response = await request(server).get('/api/audits').set('Cookie', me.cookie).expect(200)
    const body = response.body as {
      total: number
      items: { fileName: string; packages?: unknown }[]
    }
    expect(body.total).toBe(2)
    expect(body.items.map((item) => item.fileName)).toEqual(['second.json', 'first.json'])
    expect(body.items[0]).not.toHaveProperty('packages')
  })

  it('returns my report with its packages', async () => {
    const me = await signIn()
    const created = await upload(me, VALID).expect(201)
    const id = (created.body as { id: string }).id
    const response = await request(server)
      .get(`/api/audits/${id}`)
      .set('Cookie', me.cookie)
      .expect(200)
    expect((response.body as { packages: unknown[] }).packages).toHaveLength(3)
  })

  it("another user's report → 404, exactly like one that does not exist", async () => {
    const owner = await signIn()
    const intruder = await signIn()
    const created = await upload(owner, VALID).expect(201)
    const id = (created.body as { id: string }).id

    const theirs = await request(server)
      .get(`/api/audits/${id}`)
      .set('Cookie', intruder.cookie)
      .expect(404)
    const missing = await request(server)
      .get(`/api/audits/${randomUUID()}`)
      .set('Cookie', intruder.cookie)
      .expect(404)
    const malformed = await request(server)
      .get('/api/audits/x')
      .set('Cookie', intruder.cookie)
      .expect(404)
    expect(theirs.body).toEqual(missing.body)
    expect(malformed.body).toEqual(missing.body)
  })
})
