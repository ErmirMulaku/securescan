import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import type { AuthContext } from '../auth/auth.types.js'
import { visibleTo } from '../auth/ownership.js'
import type { Prisma } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'
import type { CheckResult } from '../scanner/grader.js'
import type { ScanReport } from '../scanner/scanner.service.js'

// The demo account may run this many scans per calendar day (UTC), counted in the database
export const VIEWER_DAILY_SCANS = 3

// What the API returns. No userId: the caller already knows whose it is.
export interface ScanDto {
  id: string
  url: string
  finalUrl: string
  score: number
  grade: string
  results: CheckResult[]
  createdAt: Date
}

export type ScanSummary = Omit<ScanDto, 'results'>

export interface ScanQuota {
  dailyLimit: number | null // null = no daily limit for this role
  usedToday: number
  remaining: number | null
}

const SUMMARY_FIELDS = {
  id: true,
  url: true,
  finalUrl: true,
  score: true,
  grade: true,
  createdAt: true,
} as const

@Injectable()
export class ScansService {
  constructor(private readonly prisma: PrismaService) {}

  async quota(auth: AuthContext): Promise<ScanQuota> {
    const usedToday = await this.prisma.scan.count({
      where: { userId: auth.user.id, createdAt: { gte: startOfUtcDay(new Date()) } },
    })
    if (auth.user.role !== 'VIEWER') return { dailyLimit: null, usedToday, remaining: null }
    return {
      dailyLimit: VIEWER_DAILY_SCANS,
      usedToday,
      remaining: Math.max(0, VIEWER_DAILY_SCANS - usedToday),
    }
  }

  async create(auth: AuthContext, url: string, report: ScanReport): Promise<ScanDto> {
    const scan = await this.prisma.$transaction(async (tx) => {
      if (auth.user.role === 'VIEWER') {
        // Two scans finishing at the same moment could both see "2 used" and both save.
        // A lock per user makes the count-and-save happen one at a time.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${auth.user.id}))`
        const usedToday = await tx.scan.count({
          where: { userId: auth.user.id, createdAt: { gte: startOfUtcDay(new Date()) } },
        })
        if (usedToday >= VIEWER_DAILY_SCANS) throw dailyLimitReached()
      }
      return tx.scan.create({
        data: {
          userId: auth.user.id,
          url,
          finalUrl: report.finalUrl,
          score: report.score,
          grade: report.grade,
          results: report.results as unknown as Prisma.InputJsonValue,
        },
      })
    })
    return toDto(scan)
  }

  // "My scans" for everyone, including admins: the dashboard is personal
  async list(userId: string, page: number, pageSize: number) {
    const where = { userId }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.scan.findMany({
        where,
        select: SUMMARY_FIELDS,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.scan.count({ where }),
    ])
    return { items: items satisfies ScanSummary[], page, pageSize, total }
  }

  async findVisible(auth: AuthContext, id: string): Promise<ScanDto> {
    // id AND userId (unless admin). Someone else's scan gets the same 404 as a scan that does not
    // exist, so ids cannot be probed (IDOR: Insecure Direct Object Reference).
    const scan = z.uuid().safeParse(id).success
      ? await this.prisma.scan.findFirst({ where: { id, ...visibleTo(auth) } })
      : null
    if (!scan) throw new NotFoundException('Scan not found')
    return toDto(scan)
  }
}

export function dailyLimitReached(): HttpException {
  return new HttpException(
    `The demo account can run ${VIEWER_DAILY_SCANS} scans a day. Try again tomorrow.`,
    HttpStatus.TOO_MANY_REQUESTS,
  )
}

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

function toDto(scan: {
  id: string
  url: string
  finalUrl: string
  score: number
  grade: string
  results: Prisma.JsonValue
  createdAt: Date
}): ScanDto {
  return {
    id: scan.id,
    url: scan.url,
    finalUrl: scan.finalUrl,
    score: scan.score,
    grade: scan.grade,
    // Written by our own grader, so the shape is known
    results: scan.results as unknown as CheckResult[],
    createdAt: scan.createdAt,
  }
}
