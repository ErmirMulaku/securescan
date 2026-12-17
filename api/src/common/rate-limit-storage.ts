import { Logger, type OnApplicationShutdown } from '@nestjs/common'
import { type ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler'
import type { PrismaService } from '../prisma/prisma.service.js'

// What increment() answers ({ totalHits, timeToExpire, isBlocked, timeToBlockExpire }). The
// package does not export this type by name.
type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>

const HOUR = 60 * 60 * 1000
// Old counters are deleted at most this often (on a request, like the audit log retention)
const CLEANUP_EVERY_MS = HOUR

// What the counting query returns, with times already turned into seconds by the database
interface CounterRow {
  hits: number
  timeToExpire: number
  // NULL when the key is not blocked
  timeToBlockExpire: number | null
}

// Counts hits in PostgreSQL. A fixed window per key: the first hit starts it, the hit after
// `limit` blocks the key for `blockDuration`, and the next hit after the window starts a new one.
export class DatabaseRateLimitStorage implements ThrottlerStorage {
  private readonly logger = new Logger(DatabaseRateLimitStorage.name)
  private lastCleanup = 0

  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<ThrottlerStorageRecord> {
    // One statement, so it is atomic: ten parallel requests get ten different counts, never the
    // same one (with read-then-write in two steps, two requests could both read 4 and both pass).
    // A tagged template: every ${value} is sent as a query parameter, never pasted into the SQL.
    // The database's own clock decides, so several servers with slightly different clocks agree.
    const rows = await this.prisma.$queryRaw<CounterRow[]>`
      INSERT INTO "RateLimitCounter" AS c ("key", "hits", "windowEndsAt", "blockedUntil")
      VALUES (${key}, 1, now() + ${ttl}::int * interval '1 millisecond', NULL)
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE
          WHEN c."blockedUntil" > now() THEN c."hits"
          WHEN c."windowEndsAt" <= now() THEN 1
          ELSE c."hits" + 1
        END,
        "windowEndsAt" = CASE
          WHEN c."blockedUntil" > now() THEN c."windowEndsAt"
          WHEN c."windowEndsAt" <= now() THEN now() + ${ttl}::int * interval '1 millisecond'
          ELSE c."windowEndsAt"
        END,
        "blockedUntil" = CASE
          WHEN c."blockedUntil" > now() THEN c."blockedUntil"
          WHEN c."windowEndsAt" > now() AND c."hits" + 1 > ${limit}::int
            THEN now() + ${blockDuration}::int * interval '1 millisecond'
          ELSE NULL
        END
      RETURNING
        "hits",
        GREATEST(0, CEIL(EXTRACT(EPOCH FROM ("windowEndsAt" - now()))))::int AS "timeToExpire",
        GREATEST(0, CEIL(EXTRACT(EPOCH FROM ("blockedUntil" - now()))))::int AS "timeToBlockExpire"`
    const row = rows[0]
    if (!row) throw new Error('Rate limit counter was not written')

    await this.deleteOldCounters()
    const timeToBlockExpire = row.timeToBlockExpire ?? 0
    return {
      totalHits: row.hits,
      timeToExpire: row.timeToExpire,
      isBlocked: timeToBlockExpire > 0,
      timeToBlockExpire,
    }
  }

  // Counters whose window and block are both over are useless. Deleting them keeps the table at
  // roughly "one row per client per hour". A failure only means they stay a little longer.
  private async deleteOldCounters(now = Date.now()): Promise<void> {
    if (now - this.lastCleanup < CLEANUP_EVERY_MS) return
    this.lastCleanup = now
    try {
      const at = new Date(now)
      await this.prisma.rateLimitCounter.deleteMany({
        where: {
          windowEndsAt: { lt: at },
          OR: [{ blockedUntil: null }, { blockedUntil: { lt: at } }],
        },
      })
    } catch (error) {
      this.logger.warn(
        `Deleting old rate-limit counters failed (${error instanceof Error ? error.name : 'unknown'})`,
      )
    }
  }
}

// Login and register use the database: they are counted per IP, before anyone is signed in, so
// they are what stops password guessing and mass sign-ups. On Lambda every instance has its own
// memory, and a new instance starts at zero, so in-memory counts would be easy to get around.
// Scans and uploads stay in memory: they are counted per signed-in user and only limit cost.
export const DATABASE_LIMITS: ReadonlySet<string> = new Set(['login', 'register'])

// The storage the throttler uses: picks the database or memory by limit name
export class RateLimitStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly database: DatabaseRateLimitStorage
  private readonly memory = new ThrottlerStorageService()

  constructor(prisma: PrismaService) {
    this.database = new DatabaseRateLimitStorage(prisma)
  }

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    return DATABASE_LIMITS.has(throttlerName)
      ? this.database.increment(key, ttl, limit, blockDuration)
      : this.memory.increment(key, ttl, limit, blockDuration, throttlerName)
  }

  onApplicationShutdown(): void {
    this.memory.onApplicationShutdown()
  }
}
