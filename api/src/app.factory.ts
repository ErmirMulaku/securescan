import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module.js'
import type { Env } from './config/env.js'

// Shared by main.ts and the e2e tests, so tests run the same setup as the real server
export async function createApp(env: Env): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(env))
  app.setGlobalPrefix('api')
  app.enableShutdownHooks()
  return app
}
