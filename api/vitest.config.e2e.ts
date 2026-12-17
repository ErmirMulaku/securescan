import { defineConfig } from 'vitest/config'
import { testDatabaseUrl } from './test/test-database.js'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The e2e files share one database and each cleans up its test users, so they must not
    // run at the same time (one file would delete the other's users mid-test)
    fileParallelism: false,
    globalSetup: ['./test/global-setup.ts'],
    // Database rate-limit counters start at zero in every test
    setupFiles: ['./test/fresh-rate-limits.ts'],
    // Every e2e test talks to the separate test database, never to the development data
    env: { DATABASE_URL: testDatabaseUrl() },
  },
})
