import { http } from './http'

export interface HealthResponse {
  ok: boolean
  db: 'up' | 'down'
}

export async function fetchHealth(): Promise<HealthResponse> {
  const { data } = await http.get<HealthResponse>('/health')
  return data
}
