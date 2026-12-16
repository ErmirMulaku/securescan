import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import * as authApi from '@/api/auth'
import { httpError } from '@/api/__tests__/httpError'
import { useAuthStore } from '../auth'

vi.mock('@/api/auth')

const admin = { id: 'u1', email: 'admin@example.com', role: 'ADMIN' as const }
const session = { user: admin, csrfToken: 'csrf-123' }

describe('useAuthStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
  })

  it('starts signed out', () => {
    const auth = useAuthStore()
    expect(auth.user).toBeNull()
    expect(auth.isLoggedIn).toBe(false)
    expect(auth.isAdmin).toBe(false)
  })

  it('fetchMe() stores the user and CSRF token from /auth/me', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session)
    const auth = useAuthStore()
    await auth.fetchMe()
    expect(auth.user).toEqual(admin)
    expect(auth.csrfToken).toBe('csrf-123')
    expect(auth.isAdmin).toBe(true)
  })

  it('fetchMe() clears the store on a 401', async () => {
    vi.mocked(authApi.getMe).mockRejectedValue(httpError(401))
    const auth = useAuthStore()
    await auth.fetchMe()
    expect(auth.user).toBeNull()
    expect(auth.csrfToken).toBeNull()
  })

  it('ready() asks the API only once, however often it is called', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session)
    const auth = useAuthStore()
    await Promise.all([auth.ready(), auth.ready()])
    await auth.ready()
    expect(authApi.getMe).toHaveBeenCalledTimes(1)
  })

  it('login() stores the session; a failed login keeps it empty and rethrows', async () => {
    const auth = useAuthStore()
    vi.mocked(authApi.login).mockRejectedValueOnce(httpError(401))
    await expect(auth.login('admin@example.com', 'wrong')).rejects.toThrow('status code 401')
    expect(auth.user).toBeNull()

    vi.mocked(authApi.login).mockResolvedValueOnce(session)
    await auth.login('admin@example.com', 'right')
    expect(auth.user).toEqual(admin)
  })

  it('register() creates the account, then signs in', async () => {
    vi.mocked(authApi.register).mockResolvedValue(admin)
    vi.mocked(authApi.login).mockResolvedValue(session)
    const auth = useAuthStore()
    await auth.register('admin@example.com', 'a long password')
    expect(authApi.register).toHaveBeenCalledWith('admin@example.com', 'a long password')
    expect(authApi.login).toHaveBeenCalledWith('admin@example.com', 'a long password')
    expect(auth.isLoggedIn).toBe(true)
  })

  it('logout() clears the store, even when the request fails', async () => {
    vi.mocked(authApi.login).mockResolvedValue(session)
    vi.mocked(authApi.logout).mockRejectedValue(new Error('network down'))
    const auth = useAuthStore()
    await auth.login('admin@example.com', 'right')
    await expect(auth.logout()).rejects.toThrow('network down')
    expect(auth.user).toBeNull()
    expect(auth.csrfToken).toBeNull()
  })

  it('never puts anything in localStorage, sessionStorage or document.cookie', async () => {
    vi.mocked(authApi.login).mockResolvedValue(session)
    await useAuthStore().login('admin@example.com', 'right')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  })
})
