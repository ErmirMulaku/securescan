import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { getScan } from '@/api/scans'
import { httpError } from '@/api/__tests__/httpError'
import { scanFixture, XSS_VALUE } from '@/api/__tests__/scanFixture'
import { createAppRouter } from '@/router'
import ScanResultPage from '../ScanResultPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/scans')

async function openScan(id: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push(`/scans/${id}`)
  const wrapper = mount(ScanResultPage, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return wrapper
}

describe('ScanResultPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
      csrfToken: 'csrf',
    })
    vi.mocked(getScan).mockResolvedValue(scanFixture())
  })

  it('loads the scan for the id in the address', async () => {
    await openScan('11111111-1111-4111-8111-111111111111')
    expect(getScan).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111')
  })

  it('shows the grade, then one card per check with status, value, explanation and fix tip', async () => {
    const wrapper = await openScan('any')
    expect(wrapper.get('.grade-badge').text()).toContain('D')
    expect(wrapper.get('.grade-badge').text()).toContain('55/100')

    const cards = wrapper.findAll('.card')
    expect(cards).toHaveLength(3)
    expect(cards[0]?.text()).toContain('Pass')
    expect(cards[0]?.find('.tip').exists()).toBe(false)
    expect(cards[1]?.text()).toContain('Not sent')
    expect(cards[1]?.text()).toContain('Fail')
    expect(cards[1]?.text()).toContain('Fix: Send a Content-Security-Policy.')
  })

  it('shows a header value containing <script> as plain text, never as HTML', async () => {
    const wrapper = await openScan('any')
    // The exact characters are on the page...
    expect(wrapper.text()).toContain(XSS_VALUE)
    // ...but the browser never built a <script> or <img> element from them
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.html()).toContain('&lt;script&gt;')
  })

  it('shows "Scan not found" for a 404 (missing, or someone else\'s)', async () => {
    vi.mocked(getScan).mockRejectedValue(httpError(404))
    const wrapper = await openScan('someone-elses')
    expect(wrapper.get('h1').text()).toBe('Scan not found')
  })

  it('shows an error for other failures', async () => {
    vi.mocked(getScan).mockRejectedValue(httpError(500))
    const wrapper = await openScan('any')
    expect(wrapper.get('h1').text()).toBe('Could not load the scan')
  })
})
