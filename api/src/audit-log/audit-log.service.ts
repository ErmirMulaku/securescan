import { Injectable, Logger } from '@nestjs/common'
import type { AuditEvent, Prisma, Role } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'

export const RETENTION_DAYS = 90
const DAY = 24 * 60 * 60 * 1000
const CLEANUP_EVERY_MS = 60 * 60 * 1000

// What each event may store. A typed shape per event (instead of "any object") means a password,
// token, session id or cookie cannot be passed in by accident: there is no field for it.
export interface AuditDetails {
  LOGIN_SUCCESS: Record<string, never>
  // The email that was typed, to spot many attempts on one account. Never the password.
  LOGIN_FAILURE: { email: string }
  LOGOUT: Record<string, never>
  REGISTER: { email: string }
  ROLE_CHANGED: { userId: string; email: string; from: Role; to: Role }
  SCAN_CREATED: { scanId: string; url: string; grade: string }
  SCAN_BLOCKED: { url: string; reason: string }
  AUDIT_UPLOADED: { reportId: string; fileName: string; total: number }
}

export interface AuditContext {
  actorId?: string | null
  ip?: string | null
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name)
  private lastCleanup = 0

  constructor(private readonly prisma: PrismaService) {}

  async record<E extends AuditEvent>(
    event: E,
    context: AuditContext,
    details: AuditDetails[E],
  ): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          event,
          actorId: context.actorId ?? null,
          ip: context.ip ?? null,
          details: details as Prisma.InputJsonValue,
        },
      })
      await this.cleanupIfDue()
    } catch (error) {
      // Fail open: a broken log write must not lock everyone out of logging in. The failure
      // itself is reported (without the details) so it gets noticed.
      this.logger.error(
        `Could not write ${event} to the audit log (${error instanceof Error ? error.name : 'unknown'})`,
      )
    }
  }

  // Entries older than 90 days are deleted. Checked on write, at most once an hour, so no
  // separate scheduler is needed.
  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.prisma.auditLog.deleteMany({
      where: { at: { lt: new Date(now.getTime() - RETENTION_DAYS * DAY) } },
    })
    return count
  }

  private async cleanupIfDue(): Promise<void> {
    const now = Date.now()
    if (now - this.lastCleanup < CLEANUP_EVERY_MS) return
    this.lastCleanup = now
    await this.deleteExpired(new Date(now))
  }
}

// A URL as it may appear in the log: no user:password, no query string or fragment (they often
// carry tokens, e.g. ?token=… or #access_token=…), at most 500 characters.
export function urlForLog(raw: string): string {
  try {
    const url = new URL(raw)
    return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 500)
  } catch {
    // Not a URL: it might be anything the user pasted, so none of it is kept
    return '(not a URL)'
  }
}
