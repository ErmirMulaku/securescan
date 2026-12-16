import { existsSync } from 'node:fs'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { createApp } from '../src/app.factory.js'
import { parseEnv } from '../src/config/env.js'

if (existsSync('.env')) process.loadEnvFile('.env')

describe('GET /api/health', () => {
  let app: INestApplication

  afterEach(async () => {
    await app.close()
  })

  it('returns 200 and db "up" when PostgreSQL answers (needs `docker compose up -d`)', async () => {
    app = await createApp(parseEnv(process.env))
    await app.init()

    await request(app.getHttpServer()).get('/api/health').expect(200, { ok: true, db: 'up' })
  })

  it('returns 503 and db "down" when PostgreSQL is unreachable', async () => {
    // Port 1 on loopback has nothing listening, so the connection is refused straight away
    app = await createApp(
      parseEnv({ ...process.env, DATABASE_URL: 'postgresql://user:pw@127.0.0.1:1/db' }),
    )
    await app.init()

    await request(app.getHttpServer()).get('/api/health').expect(503, { ok: false, db: 'down' })
  })

  it('only serves routes under the /api prefix', async () => {
    app = await createApp(parseEnv(process.env))
    await app.init()

    await request(app.getHttpServer()).get('/health').expect(404)
  })
})
