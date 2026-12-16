import { test, expect } from '@playwright/test'

// The API is mocked at the network level, so this test only needs the Vite dev server
test('home page shows "API connected" when the health check succeeds', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: { ok: true, db: 'up' } }))
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('API connected')
})

test('home page shows "API not reachable" when the API answers 503', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ status: 503, json: { ok: false, db: 'down' } }),
  )
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('API not reachable')
})
