// Any base works: it only has to be an origin we can compare against.
const BASE = 'http://securescan.invalid'

// Returns `value` if it is a path inside this app, otherwise '/'.
// Stops open redirects like /login?redirect=https://evil.example
export function safeRedirect(value: unknown): string {
  // The query can also be missing, null or an array (?redirect=a&redirect=b)
  if (typeof value !== 'string') return '/'

  // Quick, readable rules: a path, not a protocol-relative URL (//host) or its
  // backslash form (/\host), which browsers also treat as another host
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'

  // The real check: let the URL parser decide where the value points. It strips
  // tabs and newlines exactly like the browser does, so "/\t/evil.example" is caught too.
  let url: URL
  try {
    url = new URL(value, BASE)
  } catch {
    return '/'
  }
  if (url.origin !== BASE) return '/'

  return url.pathname + url.search + url.hash
}
