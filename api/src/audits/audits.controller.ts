import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { AuditLogService } from '../audit-log/audit-log.service.js'
import type { AuthContext } from '../auth/auth.types.js'
import { CurrentAuth } from '../auth/current-auth.decorator.js'
import { Roles } from '../auth/roles.decorator.js'
import { ClientIp } from '../common/client-ip.decorator.js'
import { type PageQuery, pageQuerySchema } from '../common/pagination.js'
import { RateLimit } from '../common/rate-limit.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import {
  type AuditFailure,
  AuditParseError,
  MAX_PACKAGES,
  MAX_UPLOAD_BYTES,
  parseAuditReport,
  safeFileName,
} from './audit-parser.js'
import { type AuditReportDto, AuditsService } from './audits.service.js'

// The parts of Multer's file object this controller uses (Multer keeps the upload in memory)
interface UploadedReport {
  buffer: Buffer
  originalname: string
  size: number
}

// Short, fixed messages: nothing from the file is ever echoed back
const FAILURE_MESSAGES: Record<AuditFailure, string> = {
  INVALID_JSON: 'The file is not valid JSON',
  WRONG_SHAPE: 'The file is not an npm audit --json report (npm 7 or newer)',
  TOO_MANY_PACKAGES: `The report lists more than ${MAX_PACKAGES} packages`,
}

@Controller('audits')
export class AuditsController {
  private readonly logger = new Logger(AuditsController.name)

  constructor(
    private readonly audits: AuditsService,
    private readonly auditLog: AuditLogService,
  ) {}

  // Order matters. Guards run first: session (AuthGuard), CSRF token (CsrfGuard), 5 uploads per
  // minute per user (RateLimit). Only then does Multer read the upload, so strangers and floods
  // never get a file read at all.
  @Post()
  // The demo viewer account may look, not upload (403 from the RolesGuard, before the file is read)
  @Roles('ADMIN', 'MEMBER')
  @RateLimit('upload')
  @UseInterceptors(
    FileInterceptor('report', {
      // Check 1: size. Multer stops reading at 1 MB and Nest answers 413. The file stays in
      // memory (never written to disk) and is gone after the request.
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0, parts: 1 },
      // Read the file name as UTF-8, so "réport.json" is not garbled
      defParamCharset: 'utf8',
    }),
  )
  async upload(
    @CurrentAuth() auth: AuthContext,
    @UploadedFile() file: UploadedReport | undefined,
    @ClientIp() ip: string | null,
  ): Promise<AuditReportDto> {
    if (!file) throw new BadRequestException('Choose a file to upload (form field "report")')

    try {
      // Checks 2 and 3. The raw file is only ever in this buffer: never saved, never logged.
      const summary = parseAuditReport(file.buffer)
      const report = await this.audits.create(
        auth.user.id,
        safeFileName(file.originalname),
        summary,
      )
      await this.auditLog.record(
        'AUDIT_UPLOADED',
        { actorId: auth.user.id, ip },
        { reportId: report.id, fileName: report.fileName, total: report.counts.total },
      )
      return report
    } catch (error) {
      if (error instanceof AuditParseError) {
        this.logger.warn(`Audit upload refused for user ${auth.user.id}: ${error.reason}`)
        throw new BadRequestException(FAILURE_MESSAGES[error.reason])
      }
      throw error
    }
  }

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ) {
    return this.audits.list(auth.user.id, query.page, query.pageSize)
  }

  @Get(':id')
  findOne(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<AuditReportDto> {
    return this.audits.findVisible(auth, id)
  }
}
