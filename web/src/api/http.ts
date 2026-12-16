import axios from 'axios'

// One shared instance: every request goes to the same origin under /api.
// In development Vite proxies /api to the NestJS server, so no CORS is needed.
export const http = axios.create({
  baseURL: '/api',
  timeout: 10_000,
})
