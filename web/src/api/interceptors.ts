import { isAxiosError, type AxiosInstance } from 'axios'
import type { Router } from 'vue-router'
import type { useAuthStore } from '@/stores/auth'

// Methods that only read never need the CSRF token
const SAFE_METHODS = new Set(['get', 'head', 'options'])

// Called once in main.ts. Takes the store and router as arguments, so http.ts stays free of
// imports (no circular store ↔ http dependency) and tests can pass their own.
export function installAuthInterceptors(
  client: AxiosInstance,
  auth: ReturnType<typeof useAuthStore>,
  router: Router,
): void {
  client.interceptors.request.use((config) => {
    const method = (config.method ?? 'get').toLowerCase()
    if (!SAFE_METHODS.has(method) && auth.csrfToken) {
      config.headers.set('X-CSRF-Token', auth.csrfToken)
    }
    return config
  })

  client.interceptors.response.use(undefined, async (error: unknown) => {
    if (isAxiosError(error) && error.response?.status === 401) {
      // The session ended on the server (expired, logged out elsewhere): forget the user here too.
      // Only redirect if we thought we were signed in: a wrong password on /login is also a 401.
      const wasSignedIn = auth.isLoggedIn
      auth.clear()
      if (wasSignedIn) {
        await router.push({
          path: '/login',
          query: { redirect: router.currentRoute.value.fullPath },
        })
      }
    }
    // Callers still see the error and show their own message
    throw error
  })
}
