import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import cookieParser from 'cookie-parser'
import { AppModule } from './app.module.js'
import type { Env } from './config/env.js'

// Shared by main.ts and the e2e tests, so tests run the same setup as the real server
export async function createApp(env: Env): Promise<NestExpressApplication> {
  // bodyParser: false turns off Nest's defaults (JSON *and* HTML-form bodies)...
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
    bodyParser: false,
  })
  // ...so only JSON is read. A form on another site can POST to us without our page, but it
  // cannot send Content-Type: application/json, so its body arrives empty and fails validation.
  // This blocks "login CSRF" (logging a victim into the attacker's account). The size limit stops huge bodies.
  app.useBodyParser('json', { limit: '10kb' })
  app.use(cookieParser())

  // API answers can contain personal data: never keep them in the browser or proxy caches.
  // This is also why the Back button after logout cannot show a stored copy of /api/auth/me.
  app.use(
    (_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
      res.setHeader('Cache-Control', 'no-store')
      next()
    },
  )

  app.setGlobalPrefix('api')
  app.enableShutdownHooks()
  return app
}
