import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { createScan, getScan } from '@/api/scans'
import { httpError } from '@/api/__tests__/httpError'
import { scanFixture } from '@/api/__tests__/scanFixture'
import { createAppRouter } from '@/router'
import NewScanPage from '../NewScanPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/scans')

async function submitScan(url: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/scans/new')
  const wrapper = mount(NewScanPage, { global: { plugins: [pinia, router] } })
  await wrapper.get('input').setValue(url)
  await wrapper.get('form').trigger('submit')
  return { wrapper, router }
}

describe('NewScanPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
      csrfToken: 'csrf',
    })
    vi.mocked(getScan).mockResolvedValue(scanFixture())
  })

  it('sends the URL, shows that it is scanning, then opens the result', async () => {
    let finish: (scan: ReturnType<typeof scanFixture>) => void = () => {}
    vi.mocked(createScan).mockReturnValue(new Promise((resolve) => (finish = resolve)))

    const { wrapper, router } = await submitScan('https://example.com')
    expect(createScan).toHaveBeenCalledWith('https://example.com')
    expect(wrapper.get('button[type="submit"]').text()).toBe('Scanning…')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()

    finish(scanFixture())
    await flushPromises()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.path).toBe('/scans/11111111-1111-4111-8111-111111111111'),
    )
  })

  it.each([
    [400, 'This address is not allowed'],
    [429, '10 scans a minute'],
    [502, 'could not be reached'],
    [504, 'did not respond in time'],
  ])('explains a %i from the API', async (status, message) => {
    vi.mocked(createScan).mockRejectedValue(httpError(status))
    const { wrapper } = await submitScan('http://localhost')
    await flushPromises()
    expect(wrapper.get('.scan-error').text()).toContain(message)
    expect(wrapper.get('button[type="submit"]').text()).toBe('Scan')
  })

  it('does not call the API for a URL the form already rejects', async () => {
    await submitScan('ftp://example.com')
    expect(createScan).not.toHaveBeenCalled()
  })
})
