import type { INestApplication } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import type { App } from 'supertest/types.js'
import { createApp } from '../src/app.factory.js'
import { DatabaseRateLimitStorage } from '../src/common/rate-limit-storage.js'
import { type Env, parseEnv } from '../src/config/env.js'
import { PrismaClient } from '../src/generated/prisma/client.js'
import { APPLICATION_NAME } from '../src/prisma/pool-config.js'
import { PrismaService } from '../src/prisma/prisma.service.js'

const apps: INestApplication[] = []

async function startServer(overrides: Partial<Env> = {}): Promise<INestApplication> {
  const app = await createApp({ ...parseEnv(process.env), ...overrides })
  await app.init()
  apps.push(app)
  return app
}

async function stopServer(app: INestApplication): Promise<void> {
  await app.close()
  apps.splice(apps.indexOf(app), 1)
}

afterEach(async () => {
  // splice(0) empties the list and returns what was in it
  for (const app of apps.splice(0)) await app.close()
})

function login(app: INestApplication) {
  return request(app.getHttpServer() as App)
    .post('/api/auth/login')
    .send({ email: 'target@e2e.test', password: 'guess' })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('login and register counters in PostgreSQL', () => {
  it('two servers share one count (like two Lambda instances)', async () => {
    const first = await startServer()
    const second = await startServer()
    for (let attempt = 1; attempt <= 3; attempt++) await login(first).expect(401)
    for (let attempt = 1; attempt <= 2; attempt++) await login(second).expect(401)
    // 5 attempts in total: the 6th is refused, whichever server it reaches
    await login(first).expect(429)
    await login(second).expect(429)
  })

  it('a restart (or a new Lambda instance) does not reset the count', async () => {
    const before = await startServer()
    for (let attempt = 1; attempt <= 5; attempt++) await login(before).expect(401)
    await stopServer(before)

    const after = await startServer()
    await login(after).expect(429)
  })

  it('stores a hash of route + client + limit, never the IP address', async () => {
    const app = await startServer()
    await login(app).expect(401)
    const rows = await app.get(PrismaService).rateLimitCounter.findMany()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.key).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('DatabaseRateLimitStorage', () => {
  async function storage() {
    const app = await startServer()
    return new DatabaseRateLimitStorage(app.get(PrismaService))
  }

  it('counts 20 parallel hits as 1 to 20: no two requests see the same count', async () => {
    const store = await storage()
    const results = await Promise.all(
      Array.from({ length: 20 }, () => store.increment('parallel', 60_000, 100, 60_000)),
    )
    const counts = results.map((result) => result.totalHits).sort((a, b) => a - b)
    expect(counts).toEqual(Array.from({ length: 20 }, (_, index) => index + 1))
  })

  it('blocks the hit after the limit, then starts a new window once the block is over', async () => {
    const store = await storage()
    expect(await store.increment('window', 1000, 2, 1000)).toMatchObject({
      totalHits: 1,
      isBlocked: false,
      timeToBlockExpire: 0,
    })
    expect((await store.increment('window', 1000, 2, 1000)).isBlocked).toBe(false)
    const third = await store.increment('window', 1000, 2, 1000)
    expect(third).toMatchObject({ totalHits: 3, isBlocked: true, timeToBlockExpire: 1 })
    // Blocked: more hits are refused and not counted
    expect(await store.increment('window', 1000, 2, 1000)).toMatchObject({
      totalHits: 3,
      isBlocked: true,
    })

    await sleep(1100)
    expect(await store.increment('window', 1000, 2, 1000)).toMatchObject({
      totalHits: 1,
      isBlocked: false,
    })
  })

  it('keeps separate counts per key', async () => {
    const store = await storage()
    await store.increment('client-a', 60_000, 1, 60_000)
    expect((await store.increment('client-a', 60_000, 1, 60_000)).isBlocked).toBe(true)
    expect((await store.increment('client-b', 60_000, 1, 60_000)).isBlocked).toBe(false)
  })
})

describe('database connection pool', () => {
  // A separate connection with its own name, so watching does not count itself
  const observer = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL ?? '',
      application_name: 'securescan-e2e-observer',
    }),
  })
  afterAll(() => observer.$disconnect())

  async function appConnections(): Promise<number> {
    const rows = await observer.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM pg_stat_activity
      WHERE application_name = ${APPLICATION_NAME} AND datname = current_database()`
    return rows[0]?.count ?? 0
  }

  async function connectionsAfterIdle(overrides: Partial<Env>): Promise<[number, number]> {
    const app = await startServer(overrides)
    await request(app.getHttpServer() as App)
      .get('/api/health')
      .expect(200)
    const right = await appConnections()
    await sleep(3000)
    return [right, await appConnections()]
  }

  it('on Lambda, closes an idle connection after 2 seconds', async () => {
    const [afterRequest, afterIdle] = await connectionsAfterIdle({
      AWS_LAMBDA_RUNTIME_API: '127.0.0.1:9001',
    })
    expect(afterRequest).toBeGreaterThanOrEqual(1)
    expect(afterIdle).toBe(0)
  })

  it('elsewhere, keeps it open longer (pg’s 10 seconds)', async () => {
    const [afterRequest, afterIdle] = await connectionsAfterIdle({})
    expect(afterRequest).toBeGreaterThanOrEqual(1)
    expect(afterIdle).toBe(afterRequest)
  })
})
