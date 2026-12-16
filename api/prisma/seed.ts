import { existsSync } from 'node:fs'
import { PrismaPg } from '@prisma/adapter-pg'
import { z } from 'zod'
import { hashPassword } from '../src/auth/password.js'
import { gradeHeaders, type ResponseHeaders } from '../src/scanner/grader.js'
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
async function upsertUser(email: string, password: string, role: Role): Promise<string> {
  const normalized = email.trim().toLowerCase()
  const passwordHash = await hashPassword(password)
  const user = await prisma.user.upsert({
    where: { email: normalized },
    create: { email: normalized, passwordHash, role },
    update: { passwordHash, role },
  })
  console.log(`Seeded ${role.toLowerCase()}: ${normalized}`)
  return user.id
}

// Three example results for the demo viewer, graded by the real grader from made-up headers.
// No network call: the seed must work offline and never scan anyone's site.
const SAMPLE_SITES: { url: string; daysAgo: number; headers: ResponseHeaders }[] = [
  {
    url: 'https://well-configured.example',
    daysAgo: 3,
    headers: {
      'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
      'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(), microphone=()',
    },
  },
  {
    url: 'https://halfway-there.example',
    daysAgo: 2,
    headers: {
      'content-security-policy': "script-src 'self' 'unsafe-inline'",
      'strict-transport-security': 'max-age=86400',
      'x-frame-options': 'SAMEORIGIN',
      'x-content-type-options': 'nosniff',
      server: 'nginx/1.18.0',
    },
  },
  {
    url: 'http://legacy-shop.example',
    daysAgo: 1,
    headers: {
      server: 'Apache/2.4.41 (Ubuntu)',
      'x-powered-by': 'PHP/7.4.3',
      'set-cookie': ['PHPSESSID=abc; path=/'],
    },
  },
]

// Dated in the past, so they never count towards the viewer's 3 scans for today
async function seedViewerScans(userId: string): Promise<void> {
  await prisma.scan.deleteMany({ where: { userId } })
  for (const site of SAMPLE_SITES) {
    const report = gradeHeaders(site.headers)
    await prisma.scan.create({
      data: {
        userId,
        url: site.url,
        finalUrl: site.url,
        score: report.score,
        grade: report.grade,
        results: report.results as unknown as object,
        createdAt: new Date(Date.now() - site.daysAgo * 24 * 60 * 60 * 1000),
      },
    })
  }
  console.log(`Seeded ${SAMPLE_SITES.length} sample scans for the viewer`)
}

try {
  await upsertUser(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD, 'ADMIN')
  const viewerId = await upsertUser(env.SEED_VIEWER_EMAIL, env.SEED_VIEWER_PASSWORD, 'VIEWER')
  await seedViewerScans(viewerId)
} finally {
  await prisma.$disconnect()
}
