import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '../auth'

describe('useAuthStore (fake login)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts signed out', () => {
    const auth = useAuthStore()
    expect(auth.user).toBeNull()
    expect(auth.isLoggedIn).toBe(false)
    expect(auth.isAdmin).toBe(false)
  })

  it('signs in as member for a normal email', () => {
    const auth = useAuthStore()
    auth.login('ermir@example.com')
    expect(auth.isLoggedIn).toBe(true)
    expect(auth.user?.role).toBe('member')
    expect(auth.isAdmin).toBe(false)
  })

  it('signs in as admin for an email starting with "admin" (any case, spaces trimmed)', () => {
    const auth = useAuthStore()
    auth.login('  Admin@Example.com ')
    expect(auth.user).toMatchObject({ email: 'admin@example.com', role: 'admin' })
    expect(auth.isAdmin).toBe(true)
  })

  it('only looks at the start of the email', () => {
    const auth = useAuthStore()
    auth.login('notadmin@example.com')
    expect(auth.isAdmin).toBe(false)
  })

  it('signs out', () => {
    const auth = useAuthStore()
    auth.login('admin@example.com')
    auth.logout()
    expect(auth.user).toBeNull()
    expect(auth.isLoggedIn).toBe(false)
    expect(auth.isAdmin).toBe(false)
  })
})
