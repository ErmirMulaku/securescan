import { beforeEach, describe, expect, it, vi } from 'vitest'
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { getMe } from '@/api/auth'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/auth'
import { installAuthInterceptors } from '../interceptors'

vi.mock('@/api/auth')

const member = { id: 'u1', email: 'member@example.com', role: 'MEMBER' as const }

// A real Axios instance whose "network" is this function: records each request, answers `status`
function fakeClient(status: number) {
  const sent: InternalAxiosRequestConfig[] = []
  const client = axios.create({
    adapter: async (config) => {
      sent.push(config)
      const response = { status, statusText: '', headers: {}, config, data: {} }
      if (status >= 400) throw new AxiosError('failed', 'ERR_BAD_REQUEST', config, null, response)
      return response
    },
  })
  return { client, sent }
}

async function setup(status: number, signedIn: boolean) {
  setActivePinia(createPinia())
  vi.mocked(getMe).mockResolvedValue({ user: member, csrfToken: 'csrf-123' })
  const auth = useAuthStore()
  const router = createAppRouter(createMemoryHistory())
  await router.push('/audits')
  if (!signedIn) auth.clear()

  const { client, sent } = fakeClient(status)
  installAuthInterceptors(client, auth, router)
  return { client, sent, auth, router }
}

describe('auth interceptors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'adds X-CSRF-Token from the store to %s requests',
    async (method) => {
      const { client, sent } = await setup(200, true)
      await client.request({ method, url: '/anything' })
      expect(sent[0]?.headers.get('X-CSRF-Token')).toBe('csrf-123')
    },
  )

  it('does not add the token to GET requests', async () => {
    const { client, sent } = await setup(200, true)
    await client.get('/anything')
    expect(sent[0]?.headers.has('X-CSRF-Token')).toBe(false)
  })

  it('sends no header when signed out (no token in the store)', async () => {
    const { client, sent } = await setup(200, false)
    await client.post('/anything')
    expect(sent[0]?.headers.has('X-CSRF-Token')).toBe(false)
  })

  it('on a 401, clears the store and goes to /login, remembering the page', async () => {
    const { client, auth, router } = await setup(401, true)
    await expect(client.get('/anything')).rejects.toThrow('failed')
    expect(auth.user).toBeNull()
    expect(auth.csrfToken).toBeNull()
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe('/audits')
  })

  it('on a 401 while signed out (e.g. wrong password), does not navigate', async () => {
    const { client, router } = await setup(401, false)
    await router.replace('/login')
    await expect(client.post('/auth/login')).rejects.toThrow('failed')
    expect(router.currentRoute.value.fullPath).toBe('/login')
  })

  it('leaves other errors alone', async () => {
    const { client, auth } = await setup(500, true)
    await expect(client.get('/anything')).rejects.toThrow('failed')
    expect(auth.user).toEqual(member)
  })
})
