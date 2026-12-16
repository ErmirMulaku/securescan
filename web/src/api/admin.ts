import { http } from './http'
import type { Role, User } from './auth'

export const AUDIT_EVENTS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGOUT',
  'REGISTER',
  'ROLE_CHANGED',
  'SCAN_CREATED',
  'SCAN_BLOCKED',
  'AUDIT_UPLOADED',
] as const
export type AuditEvent = (typeof AUDIT_EVENTS)[number]

export interface AdminUser extends User {
  createdAt: string
}

export interface AuditLogEntry {
  id: string
  at: string
  event: AuditEvent
  actorId: string | null
  actorEmail: string | null
  ip: string | null
  // Shape depends on the event. Contains user-typed text (emails, URLs, file names): show as text.
  details: Record<string, string | number | undefined>
}

export interface Page<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
}

export async function listUsers(page = 1, pageSize = 50): Promise<Page<AdminUser>> {
  const { data } = await http.get<Page<AdminUser>>('/admin/users', { params: { page, pageSize } })
  return data
}

export async function changeRole(userId: string, role: Role): Promise<User> {
  const { data } = await http.patch<User>(`/admin/users/${encodeURIComponent(userId)}/role`, {
    role,
  })
  return data
}

export async function listAuditLog(
  page = 1,
  event: AuditEvent | null = null,
  pageSize = 20,
): Promise<Page<AuditLogEntry>> {
  const params = { page, pageSize, ...(event ? { event } : {}) }
  const { data } = await http.get<Page<AuditLogEntry>>('/admin/audit-log', { params })
  return data
}
