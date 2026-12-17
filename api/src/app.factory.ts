import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import cookieParser from 'cookie-parser'
import { AppModule } from './app.module.js'
import { lambdaClientIp } from './common/lambda-client-ip.js'
import type { Env } from './config/env.js'
import { securityHeaders } from './security-headers.js'

// The largest JSON body we accept (a scan URL is at most 2048 characters)
export const JSON_BODY_LIMIT = '10kb'

// Shared by main.ts and the e2e tests, so tests run the same setup as the real server
export async function createApp(env: Env): Promise<NestExpressApplication> {
  // bodyParser: false turns off Nest's defaults (JSON *and* HTML-form bodies)...
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
    bodyParser: false,
  })
  // ...so only JSON is read. A form on another site can POST to us without our page, but it
  // cannot send Content-Type: application/json, so its body arrives empty and fails validation.
  // This blocks "login CSRF". The size limit stops huge bodies before they are parsed (413).
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT })
  app.use(cookieParser())

  // Express adds "X-Powered-By: Express" by default: free information for attackers
  app.disable('x-powered-by')
  // Without a trusted proxy, req.ip is the address that connected to us. With one, Express reads
  // the client address from X-Forwarded-For, trusting only the last TRUST_PROXY hops.
  app.set('trust proxy', env.TRUST_PROXY)
  // On AWS Lambda the address comes from the Lambda Web Adapter instead (see lambda-client-ip.ts).
  // Registered before any route, so the rate limits and the audit log see the real client IP.
  if (env.CLIENT_IP_SOURCE === 'lambda-url') app.use(lambdaClientIp)

  for (const middleware of securityHeaders(env)) app.use(middleware)

  // API answers can contain personal data: never keep them in the browser or proxy caches.
  // This is also why the Back button after logout cannot show a stored copy of /api/auth/me.
  // Only /api: the built Vue files have their own caching rules (app.module.ts).
  app.use(
    '/api',
    (_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
      res.setHeader('Cache-Control', 'no-store')
      next()
    },
  )

  app.setGlobalPrefix('api')
  app.enableShutdownHooks()
  return app
}
