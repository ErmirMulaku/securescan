import { test, expect } from '@playwright/test'

// The API is mocked at the network level, so these tests only need the Vite dev server
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, json: {} }))
})

test('login page shows "API connected" when the health check succeeds', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: { ok: true, db: 'up' } }))
  await page.goto('/login')
  await expect(page.getByRole('status')).toHaveText('API connected')
})

test('login page shows "API not reachable" when the API answers 503', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ status: 503, json: { ok: false, db: 'down' } }),
  )
  await page.goto('/login')
  await expect(page.getByRole('status')).toHaveText('API not reachable')
})
