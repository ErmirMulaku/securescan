import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe, type User } from '@/api/auth'
import { httpError } from '@/api/__tests__/httpError'
import { createAppRouter } from '..'

vi.mock('@/api/auth')

const member: User = { id: 'u1', email: 'member@example.com', role: 'MEMBER' }
const admin: User = { id: 'u2', email: 'admin@example.com', role: 'ADMIN' }

// The real routes and guard. GET /auth/me is mocked: it answers `user`, or 401 when signed out.
async function navigate(path: string, user?: User) {
  setActivePinia(createPinia())
  if (user) vi.mocked(getMe).mockResolvedValue({ user, csrfToken: 'csrf' })
  else vi.mocked(getMe).mockRejectedValue(httpError(401))

  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  return router.currentRoute.value
}

describe('router guard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(['/', '/scans/new', '/scans/demo-1', '/audits', '/admin'])(
    'sends a signed-out user from %s to /login with the path to come back to',
    async (path) => {
      const route = await navigate(path)
      expect(route.path).toBe('/login')
      expect(route.query.redirect).toBe(path)
    },
  )

  it('lets a signed-out user open /login, /register and unknown pages', async () => {
    expect((await navigate('/login')).name).toBe('login')
    expect((await navigate('/register')).name).toBe('register')
    expect((await navigate('/does-not-exist')).name).toBe('not-found')
  })

  it('waits for /auth/me before deciding, so a reload keeps a valid session', async () => {
    // A slow answer: without the wait, the guard would see "no user" and bounce to /login
    setActivePinia(createPinia())
    vi.mocked(getMe).mockImplementation(
      () =>
        new Promise((resolve) => setTimeout(() => resolve({ user: admin, csrfToken: 'c' }), 50)),
    )
    const router = createAppRouter(createMemoryHistory())
    await router.push('/admin')
    expect(router.currentRoute.value.name).toBe('admin')
  })

  it('lets a member open member pages', async () => {
    expect((await navigate('/audits', member)).name).toBe('audits')
  })

  it('sends a member who opens /admin back to /', async () => {
    expect((await navigate('/admin', member)).path).toBe('/')
  })

  it('lets an admin open /admin', async () => {
    expect((await navigate('/admin', admin)).name).toBe('admin')
  })

  it('sends a signed-in user away from /login and /register', async () => {
    expect((await navigate('/login', member)).path).toBe('/')
    expect((await navigate('/register', member)).path).toBe('/')
  })
})
