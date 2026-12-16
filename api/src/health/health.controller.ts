import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common'
import { Public } from '../auth/public.decorator.js'
import { PrismaService } from '../prisma/prisma.service.js'

// Public: the login page shows the API status before anyone signs in
@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name)

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<{ ok: true; db: 'up' }> {
    try {
      // Tagged template: Prisma sends this as a parameterized query, never string-built SQL
      await this.prisma.$queryRaw`SELECT 1`
      return { ok: true, db: 'up' }
    } catch (error) {
      // Log only the error type; driver messages can contain hostnames or user names
      this.logger.warn(`Database check failed (${error instanceof Error ? error.name : 'unknown'})`)
      throw new ServiceUnavailableException({ ok: false, db: 'down' })
    }
  }
}
