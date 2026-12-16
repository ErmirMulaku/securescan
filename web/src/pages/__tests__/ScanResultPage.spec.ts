import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import ScanResultPage from '../ScanResultPage.vue'

async function openScan(id: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  // Skip the login step: this test is about rendering, the guard has its own tests
  useAuthStore().login('member@example.com')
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
