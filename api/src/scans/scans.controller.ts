import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  GatewayTimeoutException,
  Get,
  Logger,
  Param,
  Post,
  Query,
} from '@nestjs/common'
import { AuditLogService, urlForLog } from '../audit-log/audit-log.service.js'
import type { AuthContext } from '../auth/auth.types.js'
import { CurrentAuth } from '../auth/current-auth.decorator.js'
import { ClientIp } from '../common/client-ip.decorator.js'
import { type PageQuery, pageQuerySchema } from '../common/pagination.js'
import { RateLimit } from '../common/rate-limit.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { ScannerService } from '../scanner/scanner.service.js'
import { ScanTargetError } from '../scanner/ssrf-guard.js'
import { type CreateScanBody, createScanSchema } from './scans.schemas.js'
import { dailyLimitReached, type ScanDto, type ScanQuota, ScansService } from './scans.service.js'

// Fixed, short answers. The real reason (which address, which DNS error) stays in our logs,
// so the scanner cannot be used to map our network ("10.0.0.5 refused, 10.0.0.6 timed out").
const FAILURE_RESPONSES = {
  NOT_ALLOWED: () => new BadRequestException('This address is not allowed'),
  TIMEOUT: () => new GatewayTimeoutException('The site did not respond in time'),
  UNREACHABLE: () => new BadGatewayException('The site could not be reached'),
}

@Controller('scans')
export class ScansController {
  private readonly logger = new Logger(ScansController.name)

  constructor(
    private readonly scanner: ScannerService,
    private readonly scans: ScansService,
    private readonly auditLog: AuditLogService,
  ) {}

  // 10 per minute per user (see common/rate-limit.ts); viewers also 3 per day
  @Post()
  @RateLimit('scan')
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createScanSchema)) body: CreateScanBody,
    @ClientIp() ip: string | null,
  ): Promise<ScanDto> {
    // Checked before the network call, so a viewer over the limit costs us nothing.
    // ScansService.create checks again, under a lock, before saving.
    if ((await this.scans.quota(auth)).remaining === 0) throw dailyLimitReached()

    let scan: ScanDto
    try {
      const report = await this.scanner.scan(body.url)
      scan = await this.scans.create(auth, body.url, report)
    } catch (error) {
      if (error instanceof ScanTargetError) {
        this.logger.warn(`Scan refused or failed for user ${auth.user.id}: ${error.message}`)
        if (error.reason === 'NOT_ALLOWED') {
          await this.auditLog.record(
            'SCAN_BLOCKED',
            { actorId: auth.user.id, ip },
            { url: urlForLog(body.url), reason: error.reason },
          )
        }
        throw FAILURE_RESPONSES[error.reason]()
      }
      throw error
    }
    await this.auditLog.record(
      'SCAN_CREATED',
      { actorId: auth.user.id, ip },
      { scanId: scan.id, url: urlForLog(scan.url), grade: scan.grade },
    )
    return scan
  }

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ) {
    return this.scans.list(auth.user.id, query.page, query.pageSize)
  }

  // Declared before ':id', so "quota" is not taken for a scan id
  @Get('quota')
  quota(@CurrentAuth() auth: AuthContext): Promise<ScanQuota> {
    return this.scans.quota(auth)
  }

  @Get(':id')
  findOne(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<ScanDto> {
    return this.scans.findVisible(auth, id)
  }
}
