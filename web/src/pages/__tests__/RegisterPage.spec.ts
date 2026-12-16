import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe, login, register } from '@/api/auth'
import { httpError } from '@/api/__tests__/httpError'
import { createAppRouter } from '@/router'
import RegisterPage from '../RegisterPage.vue'

vi.mock('@/api/auth')

const member = { id: 'u1', email: 'new@example.com', role: 'MEMBER' as const }

async function registerWith(email: string, password: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/register')

  const wrapper = mount(RegisterPage, { global: { plugins: [pinia, router] } })
  await wrapper.get('#register-email').setValue(email)
  await wrapper.get('#register-password').setValue(password)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  return { router, wrapper }
}

describe('RegisterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockRejectedValue(httpError(401))
    vi.mocked(register).mockResolvedValue(member)
    vi.mocked(login).mockResolvedValue({ user: member, csrfToken: 'csrf' })
  })

  it('creates the account, signs in and opens the dashboard', async () => {
    const { router } = await registerWith('new@example.com', 'a long password')
    expect(register).toHaveBeenCalledWith('new@example.com', 'a long password')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('refuses a password under 12 characters without calling the API', async () => {
    const { wrapper } = await registerWith('new@example.com', 'short')
    expect(wrapper.get('[role="alert"]').text()).toContain('at least 12 characters')
    expect(register).not.toHaveBeenCalled()
  })

  it('shows a vague message when the email is taken (409)', async () => {
    vi.mocked(register).mockRejectedValue(httpError(409))
    const { wrapper } = await registerWith('taken@example.com', 'a long password')
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'This email cannot be used. Try signing in instead.',
    )
  })

  it('explains a 429 (too many sign-ups)', async () => {
    vi.mocked(register).mockRejectedValue(httpError(429))
    const { wrapper } = await registerWith('new@example.com', 'a long password')
    expect(wrapper.get('[role="alert"]').text()).toContain('Too many accounts')
  })
})
