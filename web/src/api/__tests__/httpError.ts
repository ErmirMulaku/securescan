import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'

// A failed Axios request with this HTTP status, as the real client would throw it
export function httpError(status: number): AxiosError {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig
  return new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    config,
    null,
    {
      status,
      statusText: '',
      headers: {},
      config,
      data: {},
    },
  )
}
