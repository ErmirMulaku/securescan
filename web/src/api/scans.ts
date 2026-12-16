import { http } from './http'

export type CheckStatus = 'pass' | 'warn' | 'fail'
export type Grade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface CheckResult {
  id: string
  label: string
  status: CheckStatus
  points: number
  maxPoints: number
  // Text the scanned site sent. Untrusted: always shown with {{ }}, never v-html.
  value: string | null
  explanation: string
  fixTip: string | null
}

export interface ScanSummary {
  id: string
  url: string
  finalUrl: string
  score: number
  grade: Grade
  createdAt: string
}

export interface Scan extends ScanSummary {
  results: CheckResult[]
}

export interface ScanPage {
  items: ScanSummary[]
  page: number
  pageSize: number
  total: number
}

export async function createScan(url: string): Promise<Scan> {
  const { data } = await http.post<Scan>('/scans', { url })
  return data
}

export async function listScans(page = 1, pageSize = 10): Promise<ScanPage> {
  const { data } = await http.get<ScanPage>('/scans', { params: { page, pageSize } })
  return data
}

export async function getScan(id: string): Promise<Scan> {
  // encodeURIComponent: the id comes from the address bar, so it must not change the API path
  const { data } = await http.get<Scan>(`/scans/${encodeURIComponent(id)}`)
  return data
}

export interface ScanQuota {
  dailyLimit: number | null
  usedToday: number
  remaining: number | null
}

export async function getScanQuota(): Promise<ScanQuota> {
  const { data } = await http.get<ScanQuota>('/scans/quota')
  return data
}
