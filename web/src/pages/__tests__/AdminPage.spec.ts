import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { createMemoryHistory } from 'vue-router'
import { changeRole, listAuditLog, listUsers, type AuditLogEntry } from '@/api/admin'
import { getMe } from '@/api/auth'
import { createAppRouter } from '@/router'
import AdminPage from '../AdminPage.vue'

vi.mock('@/api/auth')
vi.mock('@/api/admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/admin')>()),
  listUsers: vi.fn<typeof listUsers>(),
  changeRole: vi.fn<typeof changeRole>(),
  listAuditLog: vi.fn<typeof listAuditLog>(),
}))

const me = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' as const }
const member = { id: 'member-1', email: 'member@example.com', role: 'MEMBER' as const }

function entry(overrides: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: crypto.randomUUID(),
    at: '2026-12-16T12:00:00.000Z',
    event: 'LOGIN_FAILURE',
    actorId: null,
    actorEmail: null,
    ip: '127.0.0.1',
    details: {},
    ...overrides,
  }
}

async function openAdmin() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createAppRouter(createMemoryHistory())
  await router.push('/admin')
  const wrapper = mount(AdminPage, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return wrapper
}

describe('AdminPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getMe).mockResolvedValue({ user: me, csrfToken: 'c' })
    vi.mocked(listUsers).mockResolvedValue({
      items: [
        { ...me, createdAt: '2026-12-01T00:00:00.000Z' },
        { ...member, createdAt: '2026-12-02T00:00:00.000Z' },
      ],
      page: 1,
      pageSize: 50,
      total: 2,
    })
    vi.mocked(listAuditLog).mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 })
  })

  it('locks your own role dropdown (the API refuses it anyway)', async () => {
    const wrapper = await openAdmin()
    expect(wrapper.get('#role-admin-1').attributes('disabled')).toBeDefined()
    expect(wrapper.get('#role-member-1').attributes('disabled')).toBeUndefined()
  })

  it('changes a role and says so', async () => {
    vi.mocked(changeRole).mockResolvedValue({ ...member, role: 'ADMIN' })
    const wrapper = await openAdmin()
    await wrapper.get('#role-member-1').setValue('ADMIN')
    await flushPromises()
    expect(changeRole).toHaveBeenCalledWith('member-1', 'ADMIN')
    expect(wrapper.get('[role="status"]').text()).toBe('member@example.com is now admin.')
  })

  it('puts the dropdown back and shows the reason when the API refuses', async () => {
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig
    vi.mocked(changeRole).mockRejectedValue(
      new AxiosError('Bad Request', 'ERR_BAD_REQUEST', config, null, {
        status: 400,
        statusText: '',
        headers: {},
        config,
        data: { message: 'The last admin cannot be demoted' },
      }),
    )
    const wrapper = await openAdmin()
    await wrapper.get('#role-member-1').setValue('VIEWER')
    await flushPromises()
    expect((wrapper.get('#role-member-1').element as HTMLSelectElement).value).toBe('MEMBER')
    expect(wrapper.get('[role="alert"]').text()).toBe('The last admin cannot be demoted.')
  })

  it('filters the audit log by event', async () => {
    const wrapper = await openAdmin()
    await wrapper.get('#event-filter').setValue('LOGIN_FAILURE')
    await flushPromises()
    expect(listAuditLog).toHaveBeenLastCalledWith(1, 'LOGIN_FAILURE')
  })

  it('shows typed emails and URLs from the log as text, never as HTML', async () => {
    const hostile = '<img src=x onerror=alert(1)>@evil.example'
    vi.mocked(listAuditLog).mockResolvedValue({
      items: [
        entry({ event: 'LOGIN_FAILURE', details: { email: hostile } }),
        entry({
          event: 'SCAN_CREATED',
          actorEmail: 'member@example.com',
          details: { scanId: 's1', url: 'https://a.example/', grade: 'B' },
        }),
      ],
      page: 1,
      pageSize: 20,
      total: 2,
    })
    const wrapper = await openAdmin()
    expect(wrapper.text()).toContain(hostile)
    expect(wrapper.find('tbody img').exists()).toBe(false)
    // A created scan links to the scan, so admins can open anyone's result from the log
    expect(wrapper.get('td.details a').attributes('href')).toBe('/scans/s1')
  })
})
