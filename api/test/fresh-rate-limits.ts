import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client.js'

// Runs in every e2e file (vitest setupFiles). Login and register counters live in the database
// now, so they would carry over from one test to the next. Each test starts from zero, as it did
// when every test's server had its own in-memory counters.
// DATABASE_URL is the test database here (vitest.config.e2e.ts).
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }),
})

beforeEach(async () => {
  await prisma.rateLimitCounter.deleteMany()
})

afterAll(async () => {
  await prisma.$disconnect()
})
