import { Global, Module } from '@nestjs/common'
import { AuditLogService } from './audit-log.service.js'

// Global: auth, scans, audits and admin all record events
@Global()
@Module({
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}
