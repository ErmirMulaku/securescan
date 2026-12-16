import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe, login } from '@/api/auth'
import { httpError } from '@/api/__tests__/httpError'
import { createAppRouter } from '@/router'
import LoginPage from '../LoginPage.vue'

vi.mock('@/api/auth')

const member = { id: 'u1', email: 'member@example.com', role: 'MEMBER' as const }

// Opens /login?redirect=<redirect>, fills the form, submits, and returns the router and page.
// Pages are lazy-loaded, so tests use vi.waitFor: the navigation can finish a little after the click.
async function signInWith(
  redirect: string | undefined,
  email = 'member@example.com',
  password = 'pw',
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push({ path: '/login', query: redirect === undefined ? {} : { redirect } })

  const wrapper = mount(LoginPage, { global: { plugins: [pinia, router] } })
  await wrapper.get('#login-email').setValue(email)
  await wrapper.get('#login-password').setValue(password)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  return { router, wrapper }
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockRejectedValue(httpError(401))
    vi.mocked(login).mockResolvedValue({ user: member, csrfToken: 'csrf' })
  })

  it('sends the email and password to the API', async () => {
    await signInWith(undefined, 'member@example.com', 'my password')
    expect(login).toHaveBeenCalledWith('member@example.com', 'my password')
  })

  it('goes back to the page the user wanted', async () => {
    const { router } = await signInWith('/audits')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/audits'))
  })

  it('goes to / when there is no redirect', async () => {
    const { router } = await signInWith(undefined)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
    'ignores the open redirect %s and goes to /',
    async (redirect) => {
      const { router } = await signInWith(redirect)
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
    },
  )

  it('still applies the role check after the redirect: a member asking for /admin lands on /', async () => {
    const { router } = await signInWith('/admin')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('shows one generic message for a wrong email or password, and clears the password', async () => {
    vi.mocked(login).mockRejectedValue(httpError(401))
    const { router, wrapper } = await signInWith(undefined)
    expect(wrapper.get('[role="alert"]').text()).toBe('Email or password is wrong.')
    expect((wrapper.get('#login-password').element as HTMLInputElement).value).toBe('')
    expect(router.currentRoute.value.path).toBe('/login')
  })

  it('explains a 429 (too many attempts)', async () => {
    vi.mocked(login).mockRejectedValue(httpError(429))
    const { wrapper } = await signInWith(undefined)
    expect(wrapper.get('[role="alert"]').text()).toContain('Too many attempts')
  })

  it('asks for both fields before calling the API', async () => {
    const { wrapper } = await signInWith(undefined, '', '')
    expect(wrapper.get('[role="alert"]').text()).toBe('Enter your email and password.')
    expect(login).not.toHaveBeenCalled()
  })
})
