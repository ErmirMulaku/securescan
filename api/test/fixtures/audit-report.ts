// Builds an npm audit v2 report (the shape `npm audit --json` prints since npm 7).
// Used by the unit tests and the e2e tests.

type Severity = 'info' | 'low' | 'moderate' | 'high' | 'critical'

export function vulnerability(
  name: string,
  severity: Severity,
  extra: Record<string, unknown> = {},
) {
  return {
    name,
    severity,
    isDirect: true,
    via: [
      {
        source: 1096302,
        name,
        title: 'Prototype pollution',
        url: 'https://github.com/advisories/GHSA-x',
      },
    ],
    effects: [],
    range: '<1.2.3',
    nodes: [`node_modules/${name}`],
    fixAvailable: { name, version: '1.2.3', isSemVerMajor: false },
    ...extra,
  }
}

export function auditReport(vulnerabilities: Record<string, unknown>) {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }
  for (const entry of Object.values(vulnerabilities)) {
    const severity = (entry as { severity?: Severity }).severity
    if (severity && severity in counts) counts[severity]++
    counts.total++
  }
  return {
    auditReportVersion: 2,
    vulnerabilities,
    metadata: {
      vulnerabilities: counts,
      dependencies: { prod: 10, dev: 20, optional: 0, peer: 0, peerOptional: 0, total: 30 },
    },
  }
}

export const SAMPLE_REPORT = auditReport({
  lodash: vulnerability('lodash', 'high'),
  axios: vulnerability('axios', 'critical', { fixAvailable: true }),
  minimatch: vulnerability('minimatch', 'low', { isDirect: false, fixAvailable: false }),
})
