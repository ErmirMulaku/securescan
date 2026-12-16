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
import type { AuthContext } from '../auth/auth.types.js'
import { CurrentAuth } from '../auth/current-auth.decorator.js'
import { RateLimit } from '../common/rate-limit.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { ScannerService } from '../scanner/scanner.service.js'
import { ScanTargetError } from '../scanner/ssrf-guard.js'
import {
  type CreateScanBody,
  createScanSchema,
  type ListScansQuery,
  listScansSchema,
} from './scans.schemas.js'
import { type ScanDto, ScansService } from './scans.service.js'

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
  ) {}

  // 10 per minute per user (see common/rate-limit.ts)
  @Post()
  @RateLimit('scan')
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createScanSchema)) body: CreateScanBody,
  ): Promise<ScanDto> {
    try {
      const report = await this.scanner.scan(body.url)
      return await this.scans.create(auth.user.id, body.url, report)
    } catch (error) {
      if (error instanceof ScanTargetError) {
        this.logger.warn(`Scan refused or failed for user ${auth.user.id}: ${error.message}`)
        throw FAILURE_RESPONSES[error.reason]()
      }
      throw error
    }
  }

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(listScansSchema)) query: ListScansQuery,
  ) {
    return this.scans.list(auth.user.id, query.page, query.pageSize)
  }

  @Get(':id')
  findOne(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<ScanDto> {
    return this.scans.findOwn(auth.user.id, id)
  }
}
