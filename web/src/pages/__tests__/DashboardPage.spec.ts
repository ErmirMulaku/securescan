import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { listScans, type ScanSummary } from '@/api/scans'
import { createAppRouter } from '@/router'
import DashboardPage from '../DashboardPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/scans')

function summary(n: number): ScanSummary {
  return {
    id: `id-${n}`,
    url: `https://site${n}.example`,
    finalUrl: `https://site${n}.example/`,
    score: 80,
    grade: 'B',
    createdAt: '2026-12-16T12:00:00.000Z',
  }
}

async function openDashboard() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/')
  const wrapper = mount(DashboardPage, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return wrapper
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
      csrfToken: 'csrf',
    })
  })

  it('lists my recent scans with links to each result', async () => {
    vi.mocked(listScans).mockResolvedValue({
      items: [summary(1), summary(2)],
      page: 1,
      pageSize: 10,
      total: 2,
    })
    const wrapper = await openDashboard()
    const links = wrapper.findAll('tbody a')
    expect(links.map((link) => link.text())).toEqual([
      'https://site1.example',
      'https://site2.example',
    ])
    expect(links[0]?.attributes('href')).toBe('/scans/id-1')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('loads older scans on demand', async () => {
    vi.mocked(listScans)
      .mockResolvedValueOnce({ items: [summary(1)], page: 1, pageSize: 10, total: 2 })
      .mockResolvedValueOnce({ items: [summary(2)], page: 2, pageSize: 10, total: 2 })
    const wrapper = await openDashboard()
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(listScans).toHaveBeenLastCalledWith(2, 10)
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('says so when there are no scans yet', async () => {
    vi.mocked(listScans).mockResolvedValue({ items: [], page: 1, pageSize: 10, total: 0 })
    const wrapper = await openDashboard()
    expect(wrapper.text()).toContain('No scans yet')
  })
})
