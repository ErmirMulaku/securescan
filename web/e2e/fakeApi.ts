import type { Page } from '@playwright/test'

// A tiny stand-in for the NestJS API, so browser tests only need the Vite dev server and are not
// slowed by the real rate limits. The real API has its own tests in api/test/auth.e2e-spec.ts.
// Rule: an email starting with "admin" signs in as ADMIN, anything else as MEMBER.
export async function useFakeApi(page: Page) {
  let session: { user: { id: string; email: string; role: string }; csrfToken: string } | null =
    null
  const csrfHeaders: (string | undefined)[] = []

  await page.route('**/api/health', (route) => route.fulfill({ json: { ok: true, db: 'up' } }))

  await page.route('**/api/auth/me', (route) =>
    session
      ? route.fulfill({ json: session })
      : route.fulfill({ status: 401, json: { message: 'Not signed in' } }),
  )

  await page.route('**/api/auth/login', (route) => {
    const { email, password } = route.request().postDataJSON() as {
      email: string
      password: string
    }
    if (password !== 'correct password') {
      return route.fulfill({ status: 401, json: { message: 'Email or password is wrong' } })
    }
    const role = email.startsWith('admin') ? 'ADMIN' : 'MEMBER'
    session = { user: { id: 'u1', email, role }, csrfToken: 'csrf-from-fake-api' }
    return route.fulfill({ json: session })
  })

  await page.route('**/api/auth/logout', async (route) => {
    const header = await route.request().headerValue('x-csrf-token')
    csrfHeaders.push(header ?? undefined)
    // Like the real CsrfGuard: no matching header, no logout
    if (!session || header !== session.csrfToken) {
      return route.fulfill({ status: 403, json: { message: 'Missing or wrong CSRF token' } })
    }
    session = null
    return route.fulfill({ status: 204 })
  })

  // Scans: kept in memory. Private addresses are refused like the real SSRF guard would.
  const scans: Record<string, unknown>[] = []
  // A function, not a glob: '**/api/scans**' would also catch Vite's /src/api/scans.ts module
  await page.route(
    (url) => url.pathname.startsWith('/api/scans'),
    async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (!session) return route.fulfill({ status: 401, json: { message: 'Not signed in' } })

      if (request.method() === 'POST') {
        const { url } = request.postDataJSON() as { url: string }
        if (/localhost|127\.|169\.254\.|10\./.test(url)) {
          return route.fulfill({ status: 400, json: { message: 'This address is not allowed' } })
        }
        const scan = {
          id: `scan-${scans.length + 1}`,
          url,
          finalUrl: url,
          score: 35,
          grade: 'F',
          createdAt: new Date().toISOString(),
          results: [
            {
              id: 'version-disclosure',
              label: 'Server version',
              status: 'warn',
              points: -5,
              maxPoints: 0,
              value: '<script>window.__xss = true</script>',
              explanation: 'The server reveals its software version.',
              fixTip: 'Hide version numbers.',
            },
          ],
        }
        scans.unshift(scan)
        return route.fulfill({ status: 201, json: scan })
      }

      const id = path.split('/api/scans/')[1]
      if (id) {
        const scan = scans.find((item) => item.id === id)
        return scan
          ? route.fulfill({ json: scan })
          : route.fulfill({ status: 404, json: { message: 'Scan not found' } })
      }
      const items = scans.map(({ results: _results, ...summary }) => summary)
      return route.fulfill({ json: { items, page: 1, pageSize: 10, total: items.length } })
    },
  )

  // Audits: a crude stand-in for the API's checks (the real ones are tested in the API)
  const audits: Record<string, unknown>[] = []
  await page.route(
    (url) => url.pathname.startsWith('/api/audits'),
    async (route) => {
      const request = route.request()
      if (!session) return route.fulfill({ status: 401, json: { message: 'Not signed in' } })

      if (request.method() === 'POST') {
        const body = request.postDataBuffer()?.toString('utf8') ?? ''
        if (!body.includes('"auditReportVersion":2')) {
          return route.fulfill({ status: 400, json: { message: 'The file is not valid JSON' } })
        }
        const report = {
          id: `audit-${audits.length + 1}`,
          fileName: 'audit.json',
          counts: { info: 0, low: 1, moderate: 0, high: 2, critical: 1, total: 4 },
          packages: [
            {
              name: 'axios',
              severity: 'critical',
              isDirect: true,
              range: '<1.6.0',
              fixAvailable: true,
            },
            {
              name: 'lodash',
              severity: 'high',
              isDirect: true,
              range: '<4.17.21',
              fixAvailable: true,
            },
            {
              name: '<img src=x onerror=window.__xss=1>',
              severity: 'high',
              isDirect: false,
              range: '*',
              fixAvailable: false,
            },
            {
              name: 'minimatch',
              severity: 'low',
              isDirect: false,
              range: '<3.0.5',
              fixAvailable: true,
            },
          ],
          createdAt: new Date().toISOString(),
        }
        audits.unshift(report)
        return route.fulfill({ status: 201, json: report })
      }

      const id = new URL(request.url()).pathname.split('/api/audits/')[1]
      if (id) {
        const report = audits.find((item) => item.id === id)
        return report
          ? route.fulfill({ json: report })
          : route.fulfill({ status: 404, json: { message: 'Report not found' } })
      }
      const items = audits.map(({ packages: _packages, ...item }) => item)
      return route.fulfill({ json: { items, page: 1, pageSize: 10, total: items.length } })
    },
  )

  // Admin: only answers when the fake session is an admin, like the real RolesGuard
  await page.route(
    (url) => url.pathname.startsWith('/api/admin/'),
    (route) => {
      if (!session) return route.fulfill({ status: 401, json: { message: 'Not signed in' } })
      if (session.user.role !== 'ADMIN') {
        return route.fulfill({ status: 403, json: { message: 'You do not have access to this' } })
      }
      const users = [{ ...session.user, createdAt: new Date().toISOString() }]
      const path = new URL(route.request().url()).pathname
      const items = path.endsWith('/users') ? users : []
      return route.fulfill({ json: { items, page: 1, pageSize: 20, total: items.length } })
    },
  )

  return { csrfHeaders }
}

export async function signIn(page: Page, email: string, redirect?: string) {
  await page.goto(
    redirect === undefined ? '/login' : `/login?redirect=${encodeURIComponent(redirect)}`,
  )
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('correct password')
  await page.getByRole('button', { name: 'Sign in' }).click()
}
