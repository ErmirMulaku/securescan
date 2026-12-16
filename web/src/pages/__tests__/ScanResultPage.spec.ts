import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { getMe } from '@/api/auth'
import ScanResultPage from '../ScanResultPage.vue'

vi.mock('@/api/auth')

async function openScan(id: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  // Signed in as a member: this test is about rendering, the guard has its own tests
  vi.mocked(getMe).mockResolvedValue({
    user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
    csrfToken: 'csrf',
  })
  await router.push(`/scans/${id}`)
  return mount(ScanResultPage, { global: { plugins: [pinia, router] } })
}

describe('ScanResultPage', () => {
  it('shows the grade and every header', async () => {
    const wrapper = await openScan('demo-1')
    expect(wrapper.get('.grade').text()).toContain('C')
    expect(wrapper.findAll('tbody tr')).toHaveLength(5)
    expect(wrapper.text()).toContain('Not sent')
  })

  it('shows a malicious header value as plain text, never as HTML', async () => {
    const wrapper = await openScan('demo-1')
    // The text is there, exactly as the site sent it...
    expect(wrapper.text()).toContain('<img src=x onerror="alert(document.cookie)">')
    // ...but no <img> element was created, so the onerror script can never run
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('says so when the scan does not exist', async () => {
    const wrapper = await openScan('nope')
    expect(wrapper.get('h1').text()).toBe('Scan not found')
  })
})
