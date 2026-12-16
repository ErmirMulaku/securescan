import { existsSync } from 'node:fs'
import { createApp } from './app.factory.js'
import { parseEnv } from './config/env.js'

async function bootstrap(): Promise<void> {
  // Real environment variables (e.g. on Cloud Run) win; .env only fills in local development
  if (existsSync('.env')) process.loadEnvFile('.env')

  let env
  try {
    env = parseEnv(process.env)
  } catch (error) {
    // Refuse to start: a half-configured server fails later in confusing ways
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }

  const app = await createApp(env)
  await app.listen(env.PORT, env.HOST)
}

await bootstrap()
