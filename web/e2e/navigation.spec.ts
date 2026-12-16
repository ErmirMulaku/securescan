import { test, expect } from '@playwright/test'
import { signIn, useFakeApi } from './fakeApi'

let api: Awaited<ReturnType<typeof useFakeApi>>

test.beforeEach(async ({ page }) => {
  api = await useFakeApi(page)
})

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
})

test('a member does not see the Admin link, and /admin sends them back to /', async ({ page }) => {
  await signIn(page, 'member@example.com')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0)

  // A full page load: the session survives it now (cookie + GET /api/auth/me)
  await page.goto('/admin')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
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
  await page.getByLabel('Password').fill('correct password')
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

test('the scan form refuses javascript:, scans a valid URL and shows it on the dashboard', async ({
  page,
}) => {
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

  // The site's malicious header value is on screen as text, and its script never ran
  await expect(page.getByText('<script>window.__xss = true</script>')).toBeVisible()
  expect(await page.evaluate(() => (window as { __xss?: boolean }).__xss)).toBeUndefined()

  // The new scan is on the dashboard and opens again from there
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Dashboard' })
    .click()
  await page.getByRole('link', { name: 'https://example.com' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scan result')
})

test('a private address is refused with a clear message', async ({ page }) => {
  await signIn(page, 'member@example.com')
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'New scan' })
    .click()
  await page.getByLabel('Website URL').fill('http://169.254.169.254')
  await page.getByRole('button', { name: 'Scan' }).click()
  await expect(page.getByRole('alert')).toContainText('This address is not allowed')
})

test('a wrong password shows the generic message', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill('member@example.com')
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Email or password is wrong.')
})

test('sign out sends the CSRF token, and Back does not show the dashboard again', async ({
  page,
}) => {
  await signIn(page, 'member@example.com')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')

  await page.getByRole('button', { name: 'member@example.com' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  expect(api.csrfHeaders).toEqual(['csrf-from-fake-api'])

  await page.goBack()
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')
})

test('a reload keeps the user signed in', async ({ page }) => {
  await signIn(page, 'admin@example.com')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Admin' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Admin')
  await page.reload()
  await expect(page).toHaveURL('/admin')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Admin')
})
