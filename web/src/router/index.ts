import { createRouter, createWebHistory, type RouterHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { authGuard } from './guard'
import { routes } from './routes'

// A factory, so tests can build the same router with in-memory history
export function createAppRouter(
  history: RouterHistory = createWebHistory(import.meta.env.BASE_URL),
) {
  const router = createRouter({ history, routes })

  router.beforeEach(async (to) => {
    const auth = useAuthStore()
    // On app start, wait for GET /api/auth/me before deciding: the cookie may still be valid
    await auth.ready()
    return authGuard(to, auth.user)
  })

  router.afterEach((to) => {
    // Screen readers announce the new title, so each page needs its own
    document.title = to.meta.title ? `${to.meta.title} · SecureScan` : 'SecureScan'
  })

  return router
}
