import { fileURLToPath } from 'node:url'
import { type DynamicModule, Module } from '@nestjs/common'
import { ServeStaticModule } from '@nestjs/serve-static'
import { AdminModule } from './admin/admin.module.js'
import { AuditLogModule } from './audit-log/audit-log.module.js'
import { AuditsModule } from './audits/audits.module.js'
import { AuthModule } from './auth/auth.module.js'
import { RateLimitModule } from './common/rate-limit.js'
import { ENV, type Env } from './config/env.js'
import { HealthModule } from './health/health.module.js'
import { PrismaModule } from './prisma/prisma.module.js'
import { ScansModule } from './scans/scans.module.js'

// api/src and api/dist are both one level below api/, so this works from either
const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url))

// Production: this server also serves the built Vue app, so browser and API share one origin
const webApp = ServeStaticModule.forRoot({
  rootPath: WEB_DIST,
  // /api stays with Nest: an unknown /api/... route answers a JSON 404, not index.html
  exclude: ['/api/{*rest}'],
  serveStaticOptions: {
    setHeaders: (res: { setHeader(name: string, value: string): void }, path: string) => {
      // Vite puts a content hash in every /assets/ file name, so they can be cached forever.
      // index.html must always be checked again, or users would keep an old app after a deploy.
      res.setHeader(
        'Cache-Control',
        path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      )
    },
  },
})

@Module({})
export class AppModule {
  // The validated env is passed in, so the module cannot be built without it
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        PrismaModule,
        RateLimitModule,
        AuditLogModule,
        HealthModule,
        AuthModule,
        ScansModule,
        AuditsModule,
        AdminModule,
        ...(env.NODE_ENV === 'production' ? [webApp] : []),
      ],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    }
  }
}
