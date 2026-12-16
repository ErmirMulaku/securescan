import { type DynamicModule, Module } from '@nestjs/common'
import { AuthModule } from './auth/auth.module.js'
import { ENV, type Env } from './config/env.js'
import { HealthModule } from './health/health.module.js'
import { PrismaModule } from './prisma/prisma.module.js'

@Module({})
export class AppModule {
  // The validated env is passed in, so the module cannot be built without it
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule, HealthModule, AuthModule],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    }
  }
}
