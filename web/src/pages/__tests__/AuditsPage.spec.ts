import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { listAudits, uploadAudit } from '@/api/audits'
import { httpError } from '@/api/__tests__/httpError'
import { createAppRouter } from '@/router'
import AuditsPage from '../AuditsPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/audits', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/audits')>()),
  uploadAudit: vi.fn<typeof uploadAudit>(),
  listAudits: vi.fn<typeof listAudits>(),
}))

const counts = { info: 0, low: 1, moderate: 0, high: 1, critical: 1, total: 3 }

async function openPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/audits')
  const wrapper = mount(AuditsPage, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return { wrapper, router }
}

async function pick(wrapper: ReturnType<typeof mount>, file: File) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

function jsonFile(name = 'audit.json', size = 100) {
  return new File(['x'.repeat(size)], name, { type: 'application/json' })
}

describe('AuditsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'u1', email: 'member@example.com', role: 'MEMBER' },
      csrfToken: 'csrf',
    })
    vi.mocked(listAudits).mockResolvedValue({ items: [], page: 1, pageSize: 10, total: 0 })
  })

  it.each([
    ['a .js file', jsonFile('audit.js'), 'Choose a .json file.'],
    ['a file without .json', jsonFile('audit.txt'), 'Choose a .json file.'],
    ['an empty file', jsonFile('audit.json', 0), 'This file is empty.'],
    ['a file over 1 MB', jsonFile('audit.json', 1024 * 1024 + 1), 'larger than 1 MB'],
  ])('refuses %s before uploading anything', async (_label, file, message) => {
    const { wrapper } = await openPage()
    await pick(wrapper, file)
    expect(wrapper.get('[role="alert"]').text()).toContain(message)
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await wrapper.get('form').trigger('submit')
    expect(uploadAudit).not.toHaveBeenCalled()
  })

  it('uploads a .json file and opens the report', async () => {
    vi.mocked(uploadAudit).mockResolvedValue({
      id: 'r1',
      fileName: 'audit.json',
      counts,
      packages: [],
      createdAt: '2026-12-16T12:00:00.000Z',
    })
    const { wrapper, router } = await openPage()
    const file = jsonFile()
    await pick(wrapper, file)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(uploadAudit).toHaveBeenCalledWith(file)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/audits/r1'))
  })

  it("shows the API's reason when it refuses the file (e.g. a renamed .js)", async () => {
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig
    vi.mocked(uploadAudit).mockRejectedValue(
      new AxiosError('Bad Request', 'ERR_BAD_REQUEST', config, null, {
        status: 400,
        statusText: '',
        headers: {},
        config,
        data: { message: 'The file is not valid JSON' },
      }),
    )
    const { wrapper } = await openPage()
    await pick(wrapper, jsonFile())
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('The file is not valid JSON.')
  })

  it('explains 413 and 429', async () => {
    const { wrapper } = await openPage()
    for (const [status, message] of [
      [413, 'larger than 1 MB'],
      [429, '5 reports a minute'],
    ] as const) {
      vi.mocked(uploadAudit).mockRejectedValueOnce(httpError(status))
      await pick(wrapper, jsonFile())
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('[role="alert"]').text()).toContain(message)
    }
  })

  it('lists past reports with links', async () => {
    vi.mocked(listAudits).mockResolvedValue({
      items: [
        {
          id: 'r1',
          fileName: '<b>my</b>-audit.json',
          counts,
          createdAt: '2026-12-16T12:00:00.000Z',
        },
      ],
      page: 1,
      pageSize: 10,
      total: 1,
    })
    const { wrapper } = await openPage()
    const link = wrapper.get('tbody a')
    expect(link.text()).toBe('<b>my</b>-audit.json')
    expect(link.find('b').exists()).toBe(false)
    expect(link.attributes('href')).toBe('/audits/r1')
  })

  it('hides the upload form for the demo viewer', async () => {
    vi.mocked(getMe).mockResolvedValue({
      user: { id: 'v1', email: 'viewer@example.com', role: 'VIEWER' },
      csrfToken: 'csrf',
    })
    const { wrapper } = await openPage()
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('can look at reports but not upload them')
  })
})
