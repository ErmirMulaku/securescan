import { test, expect } from '@playwright/test'
import { signIn, useFakeApi } from './fakeApi'

test.beforeEach(async ({ page }) => {
  await useFakeApi(page)
  await signIn(page, 'member@example.com')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'npm audits' })
    .click()
})

test('uploading a report shows the chart and the sortable table', async ({ page }) => {
  await page.getByLabel(/Audit report/).setInputFiles({
    name: 'audit.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ auditReportVersion: 2, vulnerabilities: {}, metadata: {} }),
    ),
  })
  await page.getByRole('button', { name: 'Upload' }).click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Audit report')
  await expect(
    page.getByRole('img', { name: /Vulnerabilities by severity: 1 critical, 2 high/ }),
  ).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(4)

  // The hostile package name is text on screen, and its onerror never ran
  await expect(page.getByText('<img src=x onerror=window.__xss=1>')).toBeVisible()
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined()

  await page.getByRole('button', { name: 'Package' }).click()
  await expect(page.locator('tbody th').first()).toHaveText('<img src=x onerror=window.__xss=1>')

  await page.getByRole('link', { name: 'npm audits' }).click()
  await expect(page.getByRole('link', { name: 'audit.json' })).toBeVisible()
})

test('a .js file is refused in the browser, and a renamed one by the API', async ({ page }) => {
  const picker = page.getByLabel(/Audit report/)
  await picker.setInputFiles({
    name: 'evil.js',
    mimeType: 'text/javascript',
    buffer: Buffer.from('alert(1)'),
  })
  await expect(page.getByRole('alert')).toHaveText('Choose a .json file.')
  await expect(page.getByRole('button', { name: 'Upload' })).toBeDisabled()

  await picker.setInputFiles({
    name: 'evil.json',
    mimeType: 'application/json',
    buffer: Buffer.from('alert(1)'),
  })
  await page.getByRole('button', { name: 'Upload' }).click()
  await expect(page.getByRole('alert')).toHaveText('The file is not valid JSON.')
})
