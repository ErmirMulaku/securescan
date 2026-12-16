import { AuditParseError, MAX_PACKAGES, parseAuditReport, safeFileName } from './audit-parser.js'
import { auditReport, SAMPLE_REPORT, vulnerability } from '../../test/fixtures/audit-report.js'

function parse(value: unknown) {
  return parseAuditReport(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)))
}

function failureOf(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    if (error instanceof AuditParseError) return error.reason
    throw error
  }
  return 'NO FAILURE'
}

describe('parseAuditReport: a valid report', () => {
  it('keeps the counts and five fields per package, most severe first', () => {
    const summary = parse(SAMPLE_REPORT)
    expect(summary.counts).toEqual({ info: 0, low: 1, moderate: 0, high: 1, critical: 1, total: 3 })
    expect(summary.packages).toEqual([
      { name: 'axios', severity: 'critical', isDirect: true, range: '<1.2.3', fixAvailable: true },
      { name: 'lodash', severity: 'high', isDirect: true, range: '<1.2.3', fixAvailable: true },
      { name: 'minimatch', severity: 'low', isDirect: false, range: '<1.2.3', fixAvailable: false },
    ])
  })

  it('drops everything else from the file (via, effects, nodes, advisory URLs)', () => {
    const saved = JSON.stringify(parse(SAMPLE_REPORT))
    for (const dropped of ['via', 'effects', 'nodes', 'advisories', 'dependencies']) {
      expect(saved).not.toContain(dropped)
    }
  })

  it('accepts a report with no vulnerabilities', () => {
    expect(parse(auditReport({})).packages).toEqual([])
  })

  it('reads a UTF-8 file with a byte-order mark, and UTF-16 from Windows PowerShell', () => {
    const json = JSON.stringify(SAMPLE_REPORT)
    const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(json)])
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(json, 'utf16le')])
    expect(parseAuditReport(utf8Bom).counts.total).toBe(3)
    expect(parseAuditReport(utf16).counts.total).toBe(3)
  })
})

describe('check 2: is it JSON?', () => {
  it.each([
    ['an empty file', ''],
    ['a .js file renamed to .json', "const report = require('./x')\nmodule.exports = { report }\n"],
    ['a truncated report', JSON.stringify(SAMPLE_REPORT).slice(0, 200)],
    ['binary data', '\u0000\u0001\u00ff\u00fe PNG'],
  ])('refuses %s as INVALID_JSON', (_label, content) => {
    expect(failureOf(() => parse(content))).toBe('INVALID_JSON')
  })

  it('refuses 1 MB of nested brackets without crashing', () => {
    const deep = '['.repeat(1_000_000)
    expect(failureOf(() => parse(deep))).toBe('INVALID_JSON')
  })
})

describe('check 3: is it an npm audit v2 report?', () => {
  const lodash = vulnerability('lodash', 'high')

  it.each([
    ['plain JSON that is not a report', { hello: 'world' }],
    ['an npm 6 report (version 1, "advisories")', { auditReportVersion: 1, advisories: {} }],
    ['no metadata counts', { auditReportVersion: 2, vulnerabilities: {} }],
    ['vulnerabilities as an array', { ...auditReport({}), vulnerabilities: [lodash] }],
    ['an unknown severity', auditReport({ lodash: { ...lodash, severity: 'apocalyptic' } })],
    ['isDirect as a string', auditReport({ lodash: { ...lodash, isDirect: 'yes' } })],
    ['a missing name', auditReport({ lodash: { ...lodash, name: undefined } })],
    ['a 300-character package name', auditReport({ x: { ...lodash, name: 'a'.repeat(300) } })],
    [
      'a negative count',
      {
        ...auditReport({}),
        metadata: {
          vulnerabilities: { info: -1, low: 0, moderate: 0, high: 0, critical: 0, total: -1 },
        },
      },
    ],
    [
      'a total that is not the sum',
      {
        ...auditReport({}),
        metadata: {
          vulnerabilities: { info: 0, low: 1, moderate: 0, high: 0, critical: 0, total: 99 },
        },
      },
    ],
    ['a top-level array', [1, 2, 3]],
    ['a top-level JSON string', '"just a string"'],
  ])('refuses %s as WRONG_SHAPE', (_label, value) => {
    expect(failureOf(() => parse(value))).toBe('WRONG_SHAPE')
  })

  it(`accepts ${MAX_PACKAGES} packages but not ${MAX_PACKAGES + 1}`, () => {
    const many = (n: number) =>
      auditReport(
        Object.fromEntries(
          Array.from({ length: n }, (_, i) => [`p${i}`, vulnerability(`p${i}`, 'low')]),
        ),
      )
    expect(parse(many(MAX_PACKAGES)).packages).toHaveLength(MAX_PACKAGES)
    expect(failureOf(() => parse(many(MAX_PACKAGES + 1)))).toBe('TOO_MANY_PACKAGES')
  })

  it('a package keyed "__proto__" does not pollute Object.prototype', () => {
    const hostile = `{"auditReportVersion":2,"vulnerabilities":{"__proto__":{"name":"evil","severity":"high","isDirect":true,"range":"*","fixAvailable":false,"polluted":true}},"metadata":{"vulnerabilities":{"info":0,"low":0,"moderate":0,"high":1,"critical":0,"total":1}}}`
    const summary = parse(hostile)
    expect(summary.packages).toEqual([
      { name: 'evil', severity: 'high', isDirect: true, range: '*', fixAvailable: false },
    ])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.prototype).not.toHaveProperty('polluted')
  })
})

describe('safeFileName', () => {
  it.each([
    ['audit.json', 'audit.json'],
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\me\\report.json', 'report.json'],
    ['bad\u0000name\r\n.json', 'badname.json'],
    ['   ', 'report.json'],
    ['', 'report.json'],
  ])('%j → %j', (input, expected) => {
    expect(safeFileName(input)).toBe(expected)
  })

  it('cuts names longer than 255 characters', () => {
    expect(safeFileName(`${'a'.repeat(300)}.json`)).toHaveLength(255)
  })
})
