import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ApiStatus from '../ApiStatus.vue'
import { fetchHealth } from '@/api/health'

vi.mock('@/api/health', () => ({ fetchHealth: vi.fn<typeof fetchHealth>() }))

const mockedFetchHealth = vi.mocked(fetchHealth)

describe('ApiStatus', () => {
  beforeEach(() => {
    mockedFetchHealth.mockReset()
  })

  it('shows "API connected" when the health check succeeds', async () => {
    mockedFetchHealth.mockResolvedValue({ ok: true, db: 'up' })

    const wrapper = mount(ApiStatus)
    await flushPromises()

    expect(wrapper.get('[role="status"]').text()).toBe('API connected')
  })

  it('shows "API not reachable" when the request fails (e.g. 503 or network error)', async () => {
    mockedFetchHealth.mockRejectedValue(new Error('Request failed with status code 503'))

    const wrapper = mount(ApiStatus)
    await flushPromises()

    expect(wrapper.get('[role="status"]').text()).toBe('API not reachable')
  })

  it('shows "Checking API…" while waiting for the answer', () => {
    mockedFetchHealth.mockReturnValue(new Promise(() => {}))

    const wrapper = mount(ApiStatus)

    expect(wrapper.get('[role="status"]').text()).toBe('Checking API…')
  })
})
