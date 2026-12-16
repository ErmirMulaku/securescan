import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { ENV, type Env } from '../config/env.js'
import { PrismaClient } from '../generated/prisma/client.js'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    // No connect on startup: the API should boot and report "db: down" rather than crash.
    // The timeout stops a request from hanging when the database does not answer.
    super({
      adapter: new PrismaPg({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 3000 }),
    })
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect()
  }
}
