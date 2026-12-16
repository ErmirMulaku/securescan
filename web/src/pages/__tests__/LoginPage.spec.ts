import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import LoginPage from '../LoginPage.vue'

// Opens /login?redirect=<redirect>, signs in, and returns the router and page.
// Pages are lazy-loaded, so tests use vi.waitFor: the navigation can finish a little after the click.
async function signInWith(redirect: string | undefined, email = 'member@example.com') {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push({ path: '/login', query: redirect === undefined ? {} : { redirect } })

  const wrapper = mount(LoginPage, { global: { plugins: [pinia, router] } })
  await wrapper.get('#login-email').setValue(email)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  return { router, wrapper }
}

describe('LoginPage', () => {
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

  it('asks for an email and stays on the page when it is empty', async () => {
    const { router, wrapper } = await signInWith(undefined, '')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(wrapper.get('[role="alert"]').text()).toBe('Enter your email.')
  })
})
