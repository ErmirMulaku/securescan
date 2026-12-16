import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

export type Role = 'admin' | 'member'

export interface User {
  id: string
  email: string
  role: Role
}

export const useAuthStore = defineStore('auth', () => {
  // Kept in memory only, never in localStorage: a page reload signs you out.
  // Phase 2 replaces this with a session in an httpOnly cookie.
  const user = ref<User | null>(null)

  const isLoggedIn = computed(() => user.value !== null)
  const isAdmin = computed(() => user.value?.role === 'admin')

  // TODO phase 2: replace with the real API (POST /api/auth/login). The password is ignored.
  function login(email: string): void {
    const normalized = email.trim().toLowerCase()
    user.value = {
      id: 'fake-user-1',
      email: normalized,
      role: normalized.startsWith('admin') ? 'admin' : 'member',
    }
  }

  // TODO phase 2: replace with the real API (POST /api/auth/logout)
  function logout(): void {
    user.value = null
  }

  return { user, isLoggedIn, isAdmin, login, logout }
})
