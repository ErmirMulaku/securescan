import { existsSync } from 'node:fs'
import { PrismaPg } from '@prisma/adapter-pg'
import { z } from 'zod'
import { hashPassword } from '../src/auth/password.js'
import { PrismaClient, type Role } from '../src/generated/prisma/client.js'

if (existsSync('.env')) process.loadEnvFile('.env')

// Emails and passwords come only from the environment, never from this file
const seedEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  SEED_ADMIN_EMAIL: z.email(),
  SEED_ADMIN_PASSWORD: z.string().min(12),
  SEED_VIEWER_EMAIL: z.email(),
  SEED_VIEWER_PASSWORD: z.string().min(12),
})

const parsed = seedEnvSchema.safeParse(process.env)
if (!parsed.success) {
  // Names only, never values
  const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
  console.error(`Cannot seed. Fix these in api/.env:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
const env = parsed.data

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) })

// Running the seed again resets these two accounts to the passwords in .env
async function upsertUser(email: string, password: string, role: Role): Promise<void> {
  const normalized = email.trim().toLowerCase()
  const passwordHash = await hashPassword(password)
  await prisma.user.upsert({
    where: { email: normalized },
    create: { email: normalized, passwordHash, role },
    update: { passwordHash, role },
  })
  console.log(`Seeded ${role.toLowerCase()}: ${normalized}`)
}

try {
  await upsertUser(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD, 'ADMIN')
  await upsertUser(env.SEED_VIEWER_EMAIL, env.SEED_VIEWER_PASSWORD, 'VIEWER')
} finally {
  await prisma.$disconnect()
}
