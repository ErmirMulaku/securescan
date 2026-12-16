import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { getAudit } from '@/api/audits'
import { httpError } from '@/api/__tests__/httpError'
import { createAppRouter } from '@/router'
import AuditReportPage from '../AuditReportPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/audits', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/audits')>()),
  getAudit: vi.fn<typeof getAudit>(),
}))

async function openReport(id: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push(`/audits/${id}`)
  const wrapper = mount(AuditReportPage, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return wrapper
}

describe('AuditReportPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
      csrfToken: 'csrf',
    })
  })

  it('shows the chart and the package table', async () => {
    vi.mocked(getAudit).mockResolvedValue({
      id: 'r1',
      fileName: 'audit.json',
      counts: { info: 0, low: 0, moderate: 0, high: 1, critical: 1, total: 2 },
      packages: [
        {
          name: 'axios',
          severity: 'critical',
          isDirect: true,
          range: '<1.6.0',
          fixAvailable: true,
        },
        { name: 'lodash', severity: 'high', isDirect: true, range: '<4.17.21', fixAvailable: true },
      ],
      createdAt: '2026-12-16T12:00:00.000Z',
    })
    const wrapper = await openReport('r1')
    expect(getAudit).toHaveBeenCalledWith('r1')
    expect(wrapper.find('svg[role="img"]').exists()).toBe(true)
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    expect(wrapper.text()).toContain('2 vulnerable packages')
  })

  it('shows "Report not found" for a 404', async () => {
    vi.mocked(getAudit).mockRejectedValue(httpError(404))
    const wrapper = await openReport('someone-elses')
    expect(wrapper.get('h1').text()).toBe('Report not found')
  })
})
