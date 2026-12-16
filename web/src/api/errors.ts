import { isAxiosError } from 'axios'

// The HTTP status of a failed request, or undefined for network errors and timeouts
export function httpStatus(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined
}
