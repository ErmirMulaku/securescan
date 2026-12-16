import { test, expect, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: { ok: true, db: 'up' } }))
})

async function signIn(page: Page, email: string, redirect?: string) {
  await page.goto(
    redirect === undefined ? '/login' : `/login?redirect=${encodeURIComponent(redirect)}`,
  )
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('anything')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('every page opens from the menu (admin)', async ({ page }) => {
  await signIn(page, 'admin@example.com')
  const menu = page.getByRole('navigation', { name: 'Main' })

  for (const [link, heading] of [
    ['New scan', 'New scan'],
    ['npm audits', 'npm audits'],
    ['Admin', 'Admin'],
    ['Dashboard', 'Dashboard'],
  ]) {
    await menu.getByRole('link', { name: link }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
  }

  await page.getByRole('link', { name: 'https://example.com' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scan result')
})

test('a member does not see the Admin link, and /admin sends them back to /', async ({ page }) => {
  await signIn(page, 'member@example.com')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0)

  // Client-side navigation, so the in-memory fake session survives
  await page.evaluate(() => {
    history.pushState({}, '', '/admin')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page).toHaveURL('/')
})

test('/login?redirect=https://evil.example lands on / after login', async ({ page }) => {
  await signIn(page, 'member@example.com', 'https://evil.example')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
})

test('a signed-out visit to a protected page comes back to it after login', async ({ page }) => {
  await page.goto('/audits')
  await expect(page).toHaveURL('/login?redirect=/audits')
  await page.getByLabel('Email').fill('member@example.com')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/audits')
})

test('on a narrow window the side menu becomes a top menu', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await signIn(page, 'admin@example.com')

  const menu = page.getByRole('navigation', { name: 'Main' })
  const main = page.getByRole('main')
  const menuBox = await menu.boundingBox()
  const mainBox = await main.boundingBox()
  // The menu sits above the content and is as wide as the window
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(mainBox!.y + 1)
  expect(menuBox!.width).toBeGreaterThan(360)

  // No sideways scrolling of the whole page
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(375)

  await menu.getByRole('link', { name: 'New scan' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New scan')
})

test('the scan form refuses javascript: and opens a result for a valid URL', async ({ page }) => {
  await signIn(page, 'member@example.com')
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'New scan' })
    .click()

  await page.getByLabel('Website URL').fill('javascript:alert(1)')
  await page.getByRole('button', { name: 'Scan' }).click()
  await expect(page.getByRole('alert')).toContainText('Only http:// and https://')

  await page.getByLabel('Website URL').fill('https://example.com')
  await page.getByRole('button', { name: 'Scan' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scan result')
})
