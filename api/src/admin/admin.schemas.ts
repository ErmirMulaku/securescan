import { z } from 'zod'
import { AuditEvent, Role } from '../generated/prisma/client.js'
import { pageQuerySchema } from '../common/pagination.js'

export const changeRoleSchema = z.strictObject({
  role: z.enum(Role),
})

export const auditLogQuerySchema = pageQuerySchema.extend({
  event: z.enum(AuditEvent).optional(),
})

export type ChangeRoleBody = z.infer<typeof changeRoleSchema>
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>
