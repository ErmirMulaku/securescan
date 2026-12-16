import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { z } from 'zod'
import type { AuthContext, PublicUser } from '../auth/auth.types.js'
import type { AuditEvent, Role } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'

// Every role change takes this one database lock, so two changes never run at the same time
export const ROLE_CHANGE_LOCK = 50_001

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(page: number, pageSize: number) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        // Never the password hash
        select: { id: true, email: true, role: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count(),
    ])
    return { items, page, pageSize, total }
  }

  async changeRole(
    actor: AuthContext,
    userId: string,
    role: Role,
  ): Promise<{ user: PublicUser; from: Role }> {
    // An admin could lock themselves out by accident. Another admin must do it.
    if (userId === actor.user.id) throw new BadRequestException('You cannot change your own role')
    if (!z.uuid().safeParse(userId).success) throw new NotFoundException('User not found')

    return this.prisma.$transaction(async (tx) => {
      // Two admins demoting each other at the same moment would each see "2 admins left" and
      // both succeed, leaving none. With the lock, the second one sees the first one's change.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ROLE_CHANGE_LOCK})`

      const target = await tx.user.findUnique({ where: { id: userId } })
      if (!target) throw new NotFoundException('User not found')

      if (target.role === 'ADMIN' && role !== 'ADMIN') {
        const admins = await tx.user.count({ where: { role: 'ADMIN' } })
        if (admins <= 1) throw new BadRequestException('The last admin cannot be demoted')
      }
      // The RolesGuard checked the actor at the start of the request; check again inside the lock
      const actorNow = await tx.user.findUnique({
        where: { id: actor.user.id },
        select: { role: true },
      })
      if (actorNow?.role !== 'ADMIN') throw new ForbiddenException('You do not have access to this')

      const updated = await tx.user.update({ where: { id: userId }, data: { role } })
      return {
        user: { id: updated.id, email: updated.email, role: updated.role },
        from: target.role,
      }
    })
  }

  async listAuditLog(page: number, pageSize: number, event: AuditEvent | undefined) {
    const where = event ? { event } : {}
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { email: true } } },
        orderBy: { at: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ])
    const items = rows.map(({ actor, actorId, ...row }) => ({
      ...row,
      actorId,
      actorEmail: actor?.email ?? null,
    }))
    return { items, page, pageSize, total }
  }
}
