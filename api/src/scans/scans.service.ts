import { Injectable, NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import type { Prisma } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'
import type { CheckResult } from '../scanner/grader.js'
import type { ScanReport } from '../scanner/scanner.service.js'

// What the API returns. No userId: the caller already knows it is theirs.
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

  async create(userId: string, url: string, report: ScanReport): Promise<ScanDto> {
    const scan = await this.prisma.scan.create({
      data: {
        userId,
        url,
        finalUrl: report.finalUrl,
        score: report.score,
        grade: report.grade,
        results: report.results as unknown as Prisma.InputJsonValue,
      },
    })
    return toDto(scan)
  }

  async list(userId: string, page: number, pageSize: number) {
    // Every query is filtered by userId: a user can only ever list their own scans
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

  async findOwn(userId: string, id: string): Promise<ScanDto> {
    // id AND userId together. Someone else's scan gets the same 404 as a scan that does not
    // exist, so ids cannot be probed (IDOR: Insecure Direct Object Reference).
    const scan = z.uuid().safeParse(id).success
      ? await this.prisma.scan.findFirst({ where: { id, userId } })
      : null
    if (!scan) throw new NotFoundException('Scan not found')
    return toDto(scan)
  }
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
