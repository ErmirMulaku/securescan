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
