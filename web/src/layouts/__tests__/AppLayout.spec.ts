import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe, type Role } from '@/api/auth'
import { createAppRouter } from '@/router'
import AppLayout from '../AppLayout.vue'

vi.mock('@/api/auth')
vi.mock('@/api/health', () => ({
  fetchHealth: vi
    .fn<() => Promise<{ ok: boolean; db: 'up' }>>()
    .mockResolvedValue({ ok: true, db: 'up' }),
}))

async function layoutFor(role: Role) {
  vi.mocked(getMe).mockResolvedValue({
    user: { id: 'u1', email: 'someone@example.com', role },
    csrfToken: 'c',
  })
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/audits')
  const wrapper = mount(AppLayout, {
    global: { plugins: [pinia, router], stubs: { RouterView: true } },
  })
  await flushPromises()
  return wrapper
}

const menuLinks = (wrapper: Awaited<ReturnType<typeof layoutFor>>) =>
  wrapper
    .get('nav[aria-label="Main"]')
    .findAll('a')
    .map((link) => link.text())

describe('AppLayout menu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(['MEMBER', 'VIEWER'] as const)('hides the Admin item for a %s', async (role) => {
    expect(menuLinks(await layoutFor(role))).toEqual(['Dashboard', 'New scan', 'npm audits'])
  })

  it('shows the Admin item for an admin', async () => {
    expect(menuLinks(await layoutFor('ADMIN'))).toContain('Admin')
  })
})
