import { Injectable, NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import type { AuthContext } from '../auth/auth.types.js'
import { visibleTo } from '../auth/ownership.js'
import type { Prisma } from '../generated/prisma/client.js'
import { PrismaService } from '../prisma/prisma.service.js'
import type { AuditCounts, AuditPackage, AuditSummary } from './audit-parser.js'

export interface AuditListItem {
  id: string
  fileName: string
  counts: AuditCounts
  createdAt: Date
}

export interface AuditReportDto extends AuditListItem {
  packages: AuditPackage[]
}

@Injectable()
export class AuditsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, fileName: string, summary: AuditSummary): Promise<AuditReportDto> {
    const report = await this.prisma.auditReport.create({
      data: {
        userId,
        fileName,
        counts: summary.counts as unknown as Prisma.InputJsonValue,
        packages: summary.packages as unknown as Prisma.InputJsonValue,
      },
    })
    return toDto(report)
  }

  async list(userId: string, page: number, pageSize: number) {
    const where = { userId }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditReport.findMany({
        where,
        // The package list can be thousands of entries: not needed for the list view
        select: { id: true, fileName: true, counts: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditReport.count({ where }),
    ])
    const items: AuditListItem[] = rows.map((row) => ({
      ...row,
      counts: row.counts as unknown as AuditCounts,
    }))
    return { items, page, pageSize, total }
  }

  async findVisible(auth: AuthContext, id: string): Promise<AuditReportDto> {
    // id AND userId (unless admin): someone else's report gets the same 404 as one that does not exist
    const report = z.uuid().safeParse(id).success
      ? await this.prisma.auditReport.findFirst({ where: { id, ...visibleTo(auth) } })
      : null
    if (!report) throw new NotFoundException('Report not found')
    return toDto(report)
  }
}

function toDto(report: {
  id: string
  fileName: string
  counts: Prisma.JsonValue
  packages: Prisma.JsonValue
  createdAt: Date
}): AuditReportDto {
  // Written by our own parser, so the shapes are known
  return {
    id: report.id,
    fileName: report.fileName,
    counts: report.counts as unknown as AuditCounts,
    packages: report.packages as unknown as AuditPackage[],
    createdAt: report.createdAt,
  }
}
