import { existsSync } from 'node:fs'
import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

// Runs e2e/prod against `npm run start:prod`: NestJS serving the built Vue app and the API on one
// port, with the real security headers. Uses the API's separate test database, never real data.
if (existsSync('../api/.env')) process.loadEnvFile('../api/.env')
const testDatabaseUrl = process.env.TEST_DATABASE_URL
if (!testDatabaseUrl || !new URL(testDatabaseUrl).pathname.endsWith('_test')) {
  throw new Error('Set TEST_DATABASE_URL (a database ending in _test) in api/.env')
}

const PORT = 3100
const BASE_URL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e/prod',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Needs `npm run build` first. Migrates the test database, clears the login and register
    // counters (they live in the database, so they would survive from the last run), then
    // starts the production server.
    command: [
      'npx -w api prisma migrate deploy',
      `echo 'DELETE FROM "RateLimitCounter";' | npx -w api prisma db execute --stdin`,
      'npm run start:prod',
    ].join(' && '),
    cwd: '..',
    url: `${BASE_URL}/api/health`,
    // Always a fresh server: the in-memory scan and upload counters start at zero too
    reuseExistingServer: false,
    env: { PORT: String(PORT), DATABASE_URL: testDatabaseUrl },
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
