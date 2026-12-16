import { existsSync } from 'node:fs'

// The e2e tests create and delete users freely, so they must never run against real data.
// Two checks make a mix-up impossible: a different URL, and a database name ending in _test.
export function testDatabaseUrl(): string {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const testUrl = process.env.TEST_DATABASE_URL
  if (!testUrl) throw new Error('Set TEST_DATABASE_URL in api/.env (see api/.env.example)')
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL must not be the same as DATABASE_URL')
  }
  const name = new URL(testUrl).pathname.slice(1)
  if (!name.endsWith('_test')) throw new Error('The test database name must end in _test')
  return testUrl
}
