import { type DynamicModule, Module } from '@nestjs/common'
import { AdminModule } from './admin/admin.module.js'
import { AuditLogModule } from './audit-log/audit-log.module.js'
import { AuditsModule } from './audits/audits.module.js'
import { AuthModule } from './auth/auth.module.js'
import { RateLimitModule } from './common/rate-limit.js'
import { ENV, type Env } from './config/env.js'
import { HealthModule } from './health/health.module.js'
import { PrismaModule } from './prisma/prisma.module.js'
import { ScansModule } from './scans/scans.module.js'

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
      ],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    }
  }
}
