import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '..'
import { useAuthStore } from '@/stores/auth'

// The real routes and the real guard, only with in-memory history instead of the address bar
async function navigate(path: string, email?: string) {
  setActivePinia(createPinia())
  if (email) useAuthStore().login(email)
  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  return router.currentRoute.value
}

describe('router guard', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it.each(['/', '/scans/new', '/scans/demo-1', '/audits', '/admin'])(
    'sends a signed-out user from %s to /login with the path to come back to',
    async (path) => {
      const route = await navigate(path)
      expect(route.path).toBe('/login')
      expect(route.query.redirect).toBe(path)
    },
  )

  it('lets a signed-out user open /login and unknown pages', async () => {
    expect((await navigate('/login')).name).toBe('login')
    expect((await navigate('/does-not-exist')).name).toBe('not-found')
  })

  it('lets a member open member pages', async () => {
    const route = await navigate('/audits', 'member@example.com')
    expect(route.name).toBe('audits')
  })

  it('sends a member who opens /admin back to /', async () => {
    const route = await navigate('/admin', 'member@example.com')
    expect(route.path).toBe('/')
  })

  it('lets an admin open /admin', async () => {
    const route = await navigate('/admin', 'admin@example.com')
    expect(route.name).toBe('admin')
  })
})
