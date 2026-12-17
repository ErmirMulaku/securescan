import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { loadSsmSecrets } from './config/ssm-secrets.js'

// Container start, step 1 (docker-start.sh): apply pending migrations, then main.js starts the API.
// The Prisma CLI needs DATABASE_URL, which on Lambda lives in SSM Parameter Store, so this loads
// it the same way main.ts does and hands it to the CLI through its environment (never as an
// argument, where it would show up in process listings).
// Two instances starting at once is safe: `prisma migrate deploy` takes a database lock.
async function migrate(): Promise<number> {
  if (existsSync('.env')) process.loadEnvFile('.env')

  let secrets
  try {
    secrets = await loadSsmSecrets(process.env)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    return 1
  }

  // The CLI's own entry file, found through Node's resolver: no npx, nothing downloaded or cached
  const require = createRequire(import.meta.url)
  const cli = join(dirname(require.resolve('prisma/package.json')), 'build', 'index.js')
  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], {
    env: { ...process.env, ...secrets },
    stdio: 'inherit',
  })
  return result.status ?? 1
}

process.exitCode = await migrate()
