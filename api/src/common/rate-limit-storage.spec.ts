import type { PrismaService } from '../prisma/prisma.service.js'
import {
  DATABASE_LIMITS,
  DatabaseRateLimitStorage,
  RateLimitStorage,
} from './rate-limit-storage.js'

// A fake Prisma: the counting query answers the given row, deleteMany is recorded
function fakePrisma(row: { hits: number; timeToExpire: number; timeToBlockExpire: number | null }) {
  const queryRaw = vi.fn<() => Promise<(typeof row)[]>>(() => Promise.resolve([row]))
  const deleteMany = vi.fn<() => Promise<{ count: number }>>(() => Promise.resolve({ count: 0 }))
  const prisma = { $queryRaw: queryRaw, rateLimitCounter: { deleteMany } }
  return { prisma: prisma as unknown as PrismaService, queryRaw, deleteMany }
}

describe('RateLimitStorage (picks the database or memory)', () => {
  it('counts exactly login and register in the database', () => {
    expect([...DATABASE_LIMITS].sort()).toEqual(['login', 'register'])
  })

  it.each(['login', 'register'])('sends %s to PostgreSQL', async (name) => {
    const fake = fakePrisma({ hits: 1, timeToExpire: 60, timeToBlockExpire: null })
    await new RateLimitStorage(fake.prisma).increment('key', 60_000, 5, 60_000, name)
    expect(fake.queryRaw).toHaveBeenCalledOnce()
  })

  it.each(['scan', 'upload'])('keeps %s in memory', async (name) => {
    const fake = fakePrisma({ hits: 1, timeToExpire: 60, timeToBlockExpire: null })
    const storage = new RateLimitStorage(fake.prisma)
    const results = []
    for (let hit = 1; hit <= 3; hit++) {
      results.push(await storage.increment('key', 60_000, 2, 60_000, name))
    }
    expect(results.map((result) => result.isBlocked)).toEqual([false, false, true])
    expect(fake.queryRaw).not.toHaveBeenCalled()
    storage.onApplicationShutdown()
  })
})

describe('DatabaseRateLimitStorage', () => {
  it('reads an unblocked row: NULL block time means not blocked', async () => {
    const fake = fakePrisma({ hits: 2, timeToExpire: 41, timeToBlockExpire: null })
    expect(
      await new DatabaseRateLimitStorage(fake.prisma).increment('k', 60_000, 5, 60_000),
    ).toEqual({ totalHits: 2, timeToExpire: 41, isBlocked: false, timeToBlockExpire: 0 })
  })

  it('reads a blocked row', async () => {
    const fake = fakePrisma({ hits: 6, timeToExpire: 30, timeToBlockExpire: 60 })
    expect(
      await new DatabaseRateLimitStorage(fake.prisma).increment('k', 60_000, 5, 60_000),
    ).toEqual({ totalHits: 6, timeToExpire: 30, isBlocked: true, timeToBlockExpire: 60 })
  })

  it('deletes old counters at most once an hour, and a failure there never fails the request', async () => {
    const fake = fakePrisma({ hits: 1, timeToExpire: 60, timeToBlockExpire: null })
    fake.deleteMany.mockRejectedValueOnce(new Error('database busy'))
    const storage = new DatabaseRateLimitStorage(fake.prisma)
    await storage.increment('a', 60_000, 5, 60_000)
    await storage.increment('b', 60_000, 5, 60_000)
    expect(fake.deleteMany).toHaveBeenCalledOnce()
  })
})
