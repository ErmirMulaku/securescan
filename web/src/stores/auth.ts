import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '@/api/auth'
import type { SessionInfo, User } from '@/api/auth'

export type { Role, User } from '@/api/auth'

export const useAuthStore = defineStore('auth', () => {
  // Kept in memory only. The session itself is the httpOnly cookie: no token is ever stored in
  // JavaScript, localStorage or sessionStorage, so an XSS bug cannot steal it.
  const user = ref<User | null>(null)
  // Not a session token: it only proves a request came from our own page. Our JavaScript must be
  // able to read it to send it; another site cannot.
  const csrfToken = ref<string | null>(null)

  const isLoggedIn = computed(() => user.value !== null)
  const isAdmin = computed(() => user.value?.role === 'ADMIN')

  // The first fetchMe() on app start. The router guard waits for it, so a reload on /admin
  // does not bounce to /login before we know the cookie is still valid.
  let firstCheck: Promise<void> | undefined

  function setSession(session: SessionInfo): void {
    user.value = session.user
    csrfToken.value = session.csrfToken
  }

  function clear(): void {
    user.value = null
    csrfToken.value = null
  }

  async function fetchMe(): Promise<void> {
    try {
      setSession(await authApi.getMe())
    } catch {
      // 401 (no or ended session), network error, API down: all mean "not signed in" here
      clear()
    }
  }

  function ready(): Promise<void> {
    firstCheck ??= fetchMe()
    return firstCheck
  }

  async function login(email: string, password: string): Promise<void> {
    setSession(await authApi.login(email, password))
  }

  async function register(email: string, password: string): Promise<void> {
    await authApi.register(email, password)
    await login(email, password)
  }

  async function logout(): Promise<void> {
    try {
      await authApi.logout()
    } finally {
      // Even if the request fails, this tab forgets the user
      clear()
    }
  }

  return { user, csrfToken, isLoggedIn, isAdmin, clear, fetchMe, ready, login, register, logout }
})
