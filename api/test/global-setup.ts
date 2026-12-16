import { execFileSync } from 'node:child_process'
import { testDatabaseUrl } from './test-database.js'

// Runs once before all e2e files: creates the test database if needed and applies migrations
export default function setup(): void {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'ignore',
  })
}
