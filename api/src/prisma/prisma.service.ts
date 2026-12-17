import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { ENV, type Env } from '../config/env.js'
import { PrismaClient } from '../generated/prisma/client.js'
import { databasePoolConfig } from './pool-config.js'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    // No connect on startup: the API should boot and report "db: down" rather than crash.
    // Timeouts and the idle rule (shorter on Lambda) are in pool-config.ts.
    super({ adapter: new PrismaPg(databasePoolConfig(env)) })
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect()
  }
}
