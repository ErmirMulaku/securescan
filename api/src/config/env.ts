import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535),
  // Loopback by default, so other machines on the network cannot reach the dev server.
  // Production (Cloud Run, phase 7) sets HOST=0.0.0.0 on purpose. An IP only: no hostnames to resolve.
  HOST: z.union([z.ipv4(), z.ipv6()]).default('127.0.0.1'),
  // Secure by default: the session cookie is only sent over HTTPS. Local development over
  // plain http sets COOKIE_SECURE=false explicitly in api/.env.
  COOKIE_SECURE: z.stringbool().default(true),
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
