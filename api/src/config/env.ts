import { z } from 'zod'

const envSchema = z.object({
  // 'production' turns on the Secure cookie, HSTS and serving the built Vue app
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535),
  // Key for hashing session tokens (HMAC). Changing it signs everyone out at once.
  // Generate with: openssl rand -base64 48
  SESSION_SECRET: z.string().min(32, 'Must be at least 32 characters (openssl rand -base64 48)'),
  // Loopback by default, so other machines on the network cannot reach the dev server.
  // Production (Cloud Run, phase 7) sets HOST=0.0.0.0 on purpose. An IP only: no hostnames to resolve.
  HOST: z.union([z.ipv4(), z.ipv6()]).default('127.0.0.1'),
  // Secure by default: the session cookie is only sent over HTTPS. Local development over
  // plain http sets COOKIE_SECURE=false explicitly in api/.env.
  COOKIE_SECURE: z.stringbool().default(true),
  // How many proxies in front of the API may set X-Forwarded-For. Off by default: with no proxy,
  // that header comes straight from the client and could be anything. Cloud Run: 1 (phase 7).
  TRUST_PROXY: z
    .union([
      z.literal('false').transform(() => false as const),
      z.coerce.number().int().min(1).max(5),
    ])
    .default(false),
})

export type Env = z.infer<typeof envSchema>

// Injection token, so services receive the already-validated values instead of reading process.env
export const ENV = Symbol('ENV')

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    // Names and reasons only, never values: DATABASE_URL contains the database password
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    throw new Error(`Invalid environment variables:\n  ${problems.join('\n  ')}`)
  }
  return result.data
}
