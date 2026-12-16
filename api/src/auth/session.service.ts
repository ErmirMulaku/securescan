import { Inject, Injectable } from '@nestjs/common'
import { ENV, type Env } from '../config/env.js'
import { PrismaService } from '../prisma/prisma.service.js'
import type { AuthContext } from './auth.types.js'
import { toPublicUser } from './auth.types.js'
import {
  hashToken,
  isSessionActive,
  needsLastSeenUpdate,
  newRandomToken,
  SESSION_IDLE_MS,
  SESSION_MAX_AGE_MS,
} from './session-token.js'

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private hash(token: string): string {
    return hashToken(token, this.env.SESSION_SECRET)
  }

  // Returns the raw token exactly once, for the cookie. Only its hash is saved.
  async create(userId: string): Promise<{ token: string; csrfToken: string }> {
    const now = new Date()
    await this.deleteEndedSessions(userId, now)

    const token = newRandomToken()
    const csrfToken = newRandomToken()
    await this.prisma.session.create({
      data: {
        tokenHash: this.hash(token),
        userId,
        csrfToken,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_MAX_AGE_MS),
      },
    })
    return { token, csrfToken }
  }

  // The cookie value → the signed-in user, or null if the session is unknown or has ended
  async validate(token: string): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: this.hash(token) },
      include: { user: true },
    })
    if (!session) return null

    const now = new Date()
    if (!isSessionActive(session, now)) {
      await this.prisma.session.deleteMany({ where: { id: session.id } })
      return null
    }
    if (needsLastSeenUpdate(session, now)) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } })
    }

    return {
      user: toPublicUser(session.user),
      session: { id: session.id, csrfToken: session.csrfToken },
    }
  }

  async deleteById(id: string): Promise<void> {
    // deleteMany does not throw when the row is already gone (e.g. two logout clicks)
    await this.prisma.session.deleteMany({ where: { id } })
  }

  async deleteByToken(token: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash: this.hash(token) } })
  }

  // Housekeeping on each login, so ended sessions do not pile up in the table
  private async deleteEndedSessions(userId: string, now: Date): Promise<void> {
    await this.prisma.session.deleteMany({
      where: {
        userId,
        OR: [
          { expiresAt: { lte: now } },
          { lastSeenAt: { lte: new Date(now.getTime() - SESSION_IDLE_MS) } },
        ],
      },
    })
  }
}
