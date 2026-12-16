import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common'
import { AuditLogService } from '../audit-log/audit-log.service.js'
import type { AuthContext, PublicUser } from '../auth/auth.types.js'
import { CurrentAuth } from '../auth/current-auth.decorator.js'
import { Roles } from '../auth/roles.decorator.js'
import { ClientIp } from '../common/client-ip.decorator.js'
import { type PageQuery, pageQuerySchema } from '../common/pagination.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import {
  type AuditLogQuery,
  auditLogQuerySchema,
  type ChangeRoleBody,
  changeRoleSchema,
} from './admin.schemas.js'
import { AdminService } from './admin.service.js'

// On the class, so every route here (and every route added later) is admin-only
@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly auditLog: AuditLogService,
  ) {}

  @Get('users')
  listUsers(@Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery) {
    return this.admin.listUsers(query.page, query.pageSize)
  }

  @Patch('users/:id/role')
  async changeRole(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(changeRoleSchema)) body: ChangeRoleBody,
    @ClientIp() ip: string | null,
  ): Promise<PublicUser> {
    const { user, from } = await this.admin.changeRole(auth, id, body.role)
    if (from !== user.role) {
      await this.auditLog.record(
        'ROLE_CHANGED',
        { actorId: auth.user.id, ip },
        { userId: user.id, email: user.email, from, to: user.role },
      )
    }
    return user
  }

  @Get('audit-log')
  listAuditLog(@Query(new ZodValidationPipe(auditLogQuerySchema)) query: AuditLogQuery) {
    return this.admin.listAuditLog(query.page, query.pageSize, query.event)
  }
}
