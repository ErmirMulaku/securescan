import { existsSync } from 'node:fs'
import { createApp } from './app.factory.js'
import { parseEnv } from './config/env.js'
import { loadSsmSecrets } from './config/ssm-secrets.js'

async function bootstrap(): Promise<void> {
  // Real environment variables (e.g. on Lambda) win; .env only fills in local development
  if (existsSync('.env')) process.loadEnvFile('.env')

  let env
  try {
    // On Lambda (SSM_PARAMETER_PREFIX set) the two secrets come from SSM Parameter Store, then
    // go through the same Zod check as everything else. They are never copied into process.env.
    env = parseEnv({ ...process.env, ...(await loadSsmSecrets(process.env)) })
  } catch (error) {
    // Refuse to start: a half-configured server fails later in confusing ways
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const app = await createApp(env)
  await app.listen(env.PORT, env.HOST)
}

await bootstrap()
