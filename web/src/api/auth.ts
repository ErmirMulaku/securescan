import { http } from './http'

export type Role = 'ADMIN' | 'MEMBER' | 'VIEWER'

export interface User {
  id: string
  email: string
  role: Role
}

// What /auth/me and /auth/login return. There is deliberately no session token here:
// it lives only in the httpOnly cookie, which JavaScript cannot read.
export interface SessionInfo {
  user: User
  csrfToken: string
}

export async function getMe(): Promise<SessionInfo> {
  const { data } = await http.get<SessionInfo>('/auth/me')
  return data
}

export async function login(email: string, password: string): Promise<SessionInfo> {
  const { data } = await http.post<SessionInfo>('/auth/login', { email, password })
  return data
}

export async function register(email: string, password: string): Promise<User> {
  const { data } = await http.post<User>('/auth/register', { email, password })
  return data
}

export async function logout(): Promise<void> {
  await http.post('/auth/logout')
}
