import { z } from 'zod'

// Every uploaded file is treated as hostile. Multer enforces the size (check 1) before this file
// runs; parseAuditReport() then does check 2 (is it JSON?) and check 3 (is it an npm audit v2 report?).

export const MAX_UPLOAD_BYTES = 1024 * 1024 // 1 MB: a big real report is ~200 KB
export const MAX_PACKAGES = 5000

export const SEVERITIES = ['info', 'low', 'moderate', 'high', 'critical'] as const
export type Severity = (typeof SEVERITIES)[number]

export type AuditFailure = 'INVALID_JSON' | 'WRONG_SHAPE' | 'TOO_MANY_PACKAGES'

export class AuditParseError extends Error {
  constructor(readonly reason: AuditFailure) {
    super(reason)
    this.name = 'AuditParseError'
  }
}

const count = z.number().int().min(0).max(1_000_000)

const countsSchema = z
  .object({ info: count, low: count, moderate: count, high: count, critical: count, total: count })
  .refine(
    (counts) => SEVERITIES.reduce((sum, severity) => sum + counts[severity], 0) === counts.total,
    'total must be the sum of the severities',
  )

// One entry of `vulnerabilities`. Unknown keys (via, effects, nodes …) are dropped, not saved.
const vulnerabilitySchema = z.object({
  // 214 characters is npm's own limit for a package name
  name: z.string().min(1).max(214),
  severity: z.enum(SEVERITIES),
  isDirect: z.boolean(),
  range: z.string().max(1000),
  // npm writes true/false, or an object describing the fix ({ name, version, isSemVerMajor })
  fixAvailable: z.union([z.boolean(), z.looseObject({})]),
})

const reportSchema = z.object({
  auditReportVersion: z.literal(2),
  // Checked as "a plain object" here; its values are checked one by one below.
  // Keys are package names chosen by the uploader, so they are never used to build objects.
  vulnerabilities: z.custom<Record<string, unknown>>(
    (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  ),
  metadata: z.object({ vulnerabilities: countsSchema }),
})

export type AuditCounts = z.infer<typeof countsSchema>

export interface AuditPackage {
  name: string
  severity: Severity
  isDirect: boolean
  range: string
  fixAvailable: boolean
}

export interface AuditSummary {
  counts: AuditCounts
  packages: AuditPackage[]
}

export function parseAuditReport(content: Buffer): AuditSummary {
  // ─── Check 2: is it JSON? ───
  let data: unknown
  try {
    data = JSON.parse(decode(content))
  } catch {
    // A .js file renamed to .json, a binary, a truncated file: all end here
    throw new AuditParseError('INVALID_JSON')
  }

  // ─── Check 3: is it an npm audit v2 report? ───
  const report = reportSchema.safeParse(data)
  if (!report.success) throw new AuditParseError('WRONG_SHAPE')

  // Object.values, not the keys: a package called "__proto__" stays a harmless value in an array
  const entries = Object.values(report.data.vulnerabilities)
  // Counted before validating each entry, so a huge list is refused without the work
  if (entries.length > MAX_PACKAGES) throw new AuditParseError('TOO_MANY_PACKAGES')

  const packages = entries.map((entry): AuditPackage => {
    const parsed = vulnerabilitySchema.safeParse(entry)
    if (!parsed.success) throw new AuditParseError('WRONG_SHAPE')
    const { name, severity, isDirect, range, fixAvailable } = parsed.data
    // Only these five fields, in a new object: nothing else from the file survives
    return { name, severity, isDirect, range, fixAvailable: fixAvailable !== false }
  })

  return { counts: report.data.metadata.vulnerabilities, packages: sortBySeverity(packages) }
}

// Most severe first, then by name
function sortBySeverity(packages: AuditPackage[]): AuditPackage[] {
  const rank = (severity: Severity) => SEVERITIES.indexOf(severity)
  return [...packages].sort(
    (a, b) => rank(b.severity) - rank(a.severity) || a.name.localeCompare(b.name),
  )
}

// `npm audit --json > report.json` in Windows PowerShell writes UTF-16 with a byte-order mark
function decode(content: Buffer): string {
  if (content[0] === 0xff && content[1] === 0xfe) return content.subarray(2).toString('utf16le')
  const text = content.toString('utf8')
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

// The browser decides the file name, so it is cleaned before saving: no folders, no control
// characters, at most 255 characters
export function safeFileName(original: string): string {
  const base = original.split(/[/\\]/).pop() ?? ''
  // Matching control characters is the point here: they are removed from the name
  // oxlint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return cleaned === '' ? 'report.json' : cleaned.slice(0, 255)
}
