import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import type { User } from '@/stores/auth'
// Loads the RouteMeta types (requiresAuth, roles, title) wherever routes are read
import './meta'

// Comfort only, not security: anyone can change this code in their browser's dev tools.
// The API must check the session and role on every request (phase 2 onwards).
export function authGuard(to: RouteLocationNormalized, user: User | null): true | RouteLocationRaw {
  // `to.meta` merges the meta of parent routes, so a child of a protected layout is protected too
  if (to.meta.requiresAuth && !user) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }

  const roles = to.meta.roles
  if (roles && (!user || !roles.includes(user.role))) {
    return { path: '/' }
  }

  return true
}
