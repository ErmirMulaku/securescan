import 'vue-router'
import type { Role } from '@/stores/auth'

// Types the `meta` field of every route, so a typo like `requireAuth` is a compile error
declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    roles?: Role[]
    title?: string
  }
}
