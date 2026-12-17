import { parseEnv } from '../config/env.js'
import {
  APPLICATION_NAME,
  databasePoolConfig,
  IDLE_TIMEOUT_MS,
  LAMBDA_IDLE_TIMEOUT_MS,
} from './pool-config.js'

const baseEnv = {
  DATABASE_URL: 'postgresql://user:pw@localhost:5432/db',
  PORT: '3000',
  SESSION_SECRET: 'a-test-secret-that-is-at-least-32-chars',
}

describe('databasePoolConfig', () => {
  it('keeps pg’s usual 10-second idle timeout off Lambda', () => {
    expect(databasePoolConfig(parseEnv(baseEnv))).toEqual({
      connectionString: baseEnv.DATABASE_URL,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
      application_name: APPLICATION_NAME,
    })
    expect(IDLE_TIMEOUT_MS).toBe(10_000)
  })

  it('closes idle connections after 2 seconds on Lambda', () => {
    const env = parseEnv({ ...baseEnv, AWS_LAMBDA_RUNTIME_API: '127.0.0.1:9001' })
    expect(databasePoolConfig(env).idleTimeoutMillis).toBe(LAMBDA_IDLE_TIMEOUT_MS)
    expect(LAMBDA_IDLE_TIMEOUT_MS).toBe(2_000)
  })
})
