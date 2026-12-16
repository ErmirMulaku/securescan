import { http } from './http'

export const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'] as const
export type Severity = (typeof SEVERITIES)[number]

export type AuditCounts = Record<Severity | 'total', number>

export interface AuditPackage {
  // Text from the uploaded file. Untrusted: always shown with {{ }}, never v-html.
  name: string
  severity: Severity
  isDirect: boolean
  range: string
  fixAvailable: boolean
}

export interface AuditListItem {
  id: string
  fileName: string
  counts: AuditCounts
  createdAt: string
}

export interface AuditReport extends AuditListItem {
  packages: AuditPackage[]
}

export interface AuditPage {
  items: AuditListItem[]
  page: number
  pageSize: number
  total: number
}

// Same limit as the API. Checked in the browser only to save the user a wasted upload.
export const MAX_UPLOAD_BYTES = 1024 * 1024

export async function uploadAudit(file: File): Promise<AuditReport> {
  const form = new FormData()
  form.append('report', file)
  // Axios sets the multipart Content-Type (with its boundary) itself for FormData
  const { data } = await http.post<AuditReport>('/audits', form)
  return data
}

export async function listAudits(page = 1, pageSize = 10): Promise<AuditPage> {
  const { data } = await http.get<AuditPage>('/audits', { params: { page, pageSize } })
  return data
}

export async function getAudit(id: string): Promise<AuditReport> {
  const { data } = await http.get<AuditReport>(`/audits/${encodeURIComponent(id)}`)
  return data
}
