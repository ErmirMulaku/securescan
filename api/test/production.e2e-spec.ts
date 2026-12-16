import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { hashPassword } from '../src/auth/password.js'
import { type Env, parseEnv } from '../src/config/env.js'
import { PrismaService } from '../src/prisma/prisma.service.js'
import { gradeHeaders } from '../src/scanner/grader.js'

if (existsSync('.env')) process.loadEnvFile('.env')

const WEB_INDEX = fileURLToPath(new URL('../../web/dist/index.html', import.meta.url))
const PASSWORD = 'correct horse battery staple'

let app: INestApplication
let server: App

async function start(overrides: Partial<Env>) {
  app = await createApp({ ...parseEnv(process.env), ...overrides })
  await app.init()
  server = app.getHttpServer() as App
}

afterEach(async () => {
  await app.get(PrismaService).user.deleteMany({ where: { email: { endsWith: '@e2e.test' } } })
  await app.close()
})

describe('production server', () => {
  beforeAll(() => {
    if (!existsSync(WEB_INDEX))
      throw new Error('web/dist is missing: run `npm run build -w web` first')
  })

  beforeEach(async () => {
    await start({ NODE_ENV: 'production' })
  })

  it('self-grade: the grader from phase 3 rates our own headers A', async () => {
    const response = await request(server).get('/').expect(200)
    const report = gradeHeaders(response.headers)
    const notPassing = report.results.filter((result) => result.status !== 'pass')
    expect(notPassing).toEqual([])
    expect(report.score).toBe(100)
    expect(report.grade).toBe('A')
  })

  it('serves the Vue app at / with the exact CSP', async () => {
    const response = await request(server).get('/').expect(200)
    expect(response.text).toContain('<div id="app"></div>')
    expect(response.get('Content-Security-Policy')).toBe(
      "default-src 'self';script-src 'self';style-src 'self';img-src 'self' data:;connect-src 'self';" +
        "font-src 'self';object-src 'none';frame-ancestors 'none';base-uri 'self';form-action 'self'",
    )
    expect(response.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains')
    expect(response.get('Referrer-Policy')).toBe('no-referrer')
    expect(response.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()')
    expect(response.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('sends no X-Powered-By and no Server header, on pages and on the API', async () => {
    for (const path of ['/', '/api/health', '/api/nope']) {
      const response = await request(server).get(path)
      expect(response.get('X-Powered-By')).toBeUndefined()
      expect(response.get('Server')).toBeUndefined()
    }
  })

  it('answers Vue routes with index.html, but unknown /api routes with a JSON 404', async () => {
    const page = await request(server).get('/scans/some-id').expect(200)
    expect(page.text).toContain('<div id="app"></div>')
    const api = await request(server).get('/api/does-not-exist').expect(404)
    expect(api.body).toMatchObject({ statusCode: 404 })
  })

  it('caches hashed assets for a year, checks index.html every time, never stores /api answers', async () => {
    const index = await request(server).get('/')
    const asset = /\/assets\/index-[^"]+\.js/.exec(index.text)?.[0] ?? ''
    expect(index.get('Cache-Control')).toBe('no-cache')
    expect((await request(server).get(asset).expect(200)).get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    )
    expect((await request(server).get('/api/health')).get('Cache-Control')).toBe('no-store')
  })

  it('sets the Secure cookie flag in production, even if COOKIE_SECURE=false', async () => {
    await app.close()
    await start({ NODE_ENV: 'production', COOKIE_SECURE: false })
    const prisma = app.get(PrismaService)
    const email = `${randomUUID()}@e2e.test`
    await prisma.user.create({ data: { email, passwordHash: await hashPassword(PASSWORD) } })
    const response = await request(server)
      .post('/api/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200)
    expect(response.get('Set-Cookie')?.[0]).toMatch(/; Secure/)
  })
})

describe('development server', () => {
  beforeEach(async () => {
    await start({ NODE_ENV: 'development' })
  })

  it('sends no HSTS (browsers would remember it for a year) and does not serve web/dist', async () => {
    const response = await request(server).get('/api/health')
    expect(response.get('Strict-Transport-Security')).toBeUndefined()
    expect(response.get('Content-Security-Policy')).toContain("script-src 'self'")
    await request(server).get('/').expect(404)
  })
})
