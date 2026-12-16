import { test, expect, type Page } from '@playwright/test'

// Every Content-Security-Policy violation and script error, on every page, fails the test
function watchForProblems(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('401')) problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  return problems
}

const FAKE_SCAN = {
  id: '22222222-2222-4222-8222-222222222222',
  url: 'https://example.com',
  finalUrl: 'https://example.com/',
  score: 80,
  grade: 'B',
  createdAt: '2026-12-16T12:00:00.000Z',
  results: [
    {
      id: 'csp',
      label: 'Content-Security-Policy',
      status: 'pass',
      points: 25,
      maxPoints: 25,
      value: "default-src 'self'",
      explanation: 'The site tells the browser which scripts may run.',
      fixTip: null,
    },
  ],
}

test('register, log in, dashboard, scan page, every page, log out, Back', async ({
  page,
  context,
}) => {
  const problems = watchForProblems(page)
  const email = `prod-${Date.now()}@e2e.test`
  const password = 'a long enough password'

  // Register (signs in straight away)
  await page.goto('/register')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await expect(page.getByText('No scans yet')).toBeVisible()

  // The session cookie, as the browser sees it in production
  const sid = (await context.cookies()).find((cookie) => cookie.name === 'sid')
  expect(sid).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })
  expect(await page.evaluate(() => document.cookie)).not.toContain('sid')

  // Log out and in again through the login page
  await page.getByRole('button', { name: email }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')

  // A scan, with the scan API mocked (a real scan of a public site is not wanted in tests)
  await page.route('**/api/scans', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: FAKE_SCAN })
      : route.fallback(),
  )
  await page.route(`**/api/scans/${FAKE_SCAN.id}`, (route) => route.fulfill({ json: FAKE_SCAN }))
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.getByRole('link', { name: 'New scan' }).click()
  await page.getByLabel('Website URL').fill('https://example.com')
  await page.getByRole('button', { name: 'Scan', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scan result')
  await expect(page.locator('.grade-badge')).toContainText('B')

  // The other pages: real API, real headers
  await menu.getByRole('link', { name: 'npm audits' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('npm audits')
  await page.goto('/admin') // a member is sent back
  await expect(page).toHaveURL('/')
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
  await menu
    .or(page.getByRole('link', { name: 'Go to the dashboard' }))
    .first()
    .click()
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')

  // Log out, then Back must not show the dashboard
  await page.getByRole('button', { name: email }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')
  await page.goBack()
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')

  expect(problems).toEqual([])
})

test('the page is served with the strict CSP and no inline script or style', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'")
  const inline = await page.evaluate(() => ({
    scripts: [...document.querySelectorAll('script:not([src])')].length,
    styles: [...document.querySelectorAll('style')].length,
    styleAttributes: [...document.querySelectorAll('[style]')].length,
  }))
  expect(inline).toEqual({ scripts: 0, styles: 0, styleAttributes: 0 })
})
