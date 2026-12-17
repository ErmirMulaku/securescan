import type { Env } from '../config/env.js'

// How long an unused database connection stays open. pg's default is 10 seconds.
export const IDLE_TIMEOUT_MS = 10_000
// On AWS Lambda: much shorter. Lambda freezes an instance right after each response and may
// thaw it minutes later. By then Neon may have closed the connection, and the first query on it
// would fail. Closing idle connections after 2 seconds means a frozen instance seldom still
// holds one, and a timer that ran out during the freeze fires as soon as the instance wakes,
// usually before the next request reaches the database.
export const LAMBDA_IDLE_TIMEOUT_MS = 2_000

// Shows in PostgreSQL's pg_stat_activity, so the app's connections are easy to spot
export const APPLICATION_NAME = 'securescan'

// The pg pool settings this app uses (a subset of pg's PoolConfig)
export interface DatabasePoolConfig {
  connectionString: string
  connectionTimeoutMillis: number
  idleTimeoutMillis: number
  application_name: string
}

export function databasePoolConfig(env: Env): DatabasePoolConfig {
  return {
    connectionString: env.DATABASE_URL,
    // Stops a request from hanging when the database does not answer
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: env.AWS_LAMBDA_RUNTIME_API ? LAMBDA_IDLE_TIMEOUT_MS : IDLE_TIMEOUT_MS,
    application_name: APPLICATION_NAME,
  }
}
