import { lookup as dnsLookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import ipaddr from 'ipaddr.js'

// SSRF = Server-Side Request Forgery: tricking our server into calling an address that only it
// can reach (its own admin ports, the private network, the cloud metadata server). Every request
// the scanner makes goes through fetchHeadersSafely(). There is deliberately no option to skip a
// check: tests swap the DNS resolver and the HTTP sender, never the rules.

export const MAX_REDIRECTS = 3
export const TOTAL_TIMEOUT_MS = 5000
const USER_AGENT = 'SecureScan/1.0 (security header check)'
const ALLOWED_PORTS = new Set(['', '80', '443']) // '' = the default port for the scheme

export type ScanFailure = 'NOT_ALLOWED' | 'TIMEOUT' | 'UNREACHABLE'

// `detail` is for logs and tests only. The API answers with a fixed message per `reason`.
export class ScanTargetError extends Error {
  constructor(
    readonly reason: ScanFailure,
    detail: string,
  ) {
    super(`${reason}: ${detail}`)
    this.name = 'ScanTargetError'
  }
}

export interface ResolvedAddress {
  address: string
  family: 4 | 6
}

export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>

export const systemResolver: Resolver = async (hostname) => {
  const records = await dnsLookup(hostname, { all: true, verbatim: true })
  return records.map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }))
}

// A URL whose every resolved address passed the checks, plus the one address we will connect to
export interface CheckedTarget {
  url: URL
  hostname: string // without IPv6 brackets
  address: string
  family: 4 | 6
}

export interface HeaderResponse {
  status: number
  headers: http.IncomingHttpHeaders
}

export type Sender = (target: CheckedTarget, signal: AbortSignal) => Promise<HeaderResponse>

// ─── Step 1: the URL itself ──────────────────────────────────────────────────────────────────

export function parseTarget(raw: string): URL {
  let url: URL
  try {
    // The WHATWG parser also normalises tricks: http://2130706433 and http://0x7f.0.0.1 both
    // become 127.0.0.1 here, so the address checks below always see the real address
    url = new URL(raw)
  } catch {
    throw new ScanTargetError('NOT_ALLOWED', 'not a URL')
  }
  // file:, ftp:, gopher:, data: … can reach things http cannot
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ScanTargetError('NOT_ALLOWED', `scheme ${url.protocol}`)
  }
  // Ports 22, 5432, 6379, 8080 … are where internal services (SSH, databases, admin panels) listen
  if (!ALLOWED_PORTS.has(url.port)) {
    throw new ScanTargetError('NOT_ALLOWED', `port ${url.port}`)
  }
  // http://user:pass@host would send credentials, and hides the real host from a quick glance
  if (url.username !== '' || url.password !== '') {
    throw new ScanTargetError('NOT_ALLOWED', 'credentials in URL')
  }
  if (url.hostname === '') throw new ScanTargetError('NOT_ALLOWED', 'no host')
  return url
}

// ─── Steps 2 and 3: resolve the name, refuse any internal address ────────────────────────────

// The ranges from the phase 3 spec, plus a few more that are never a public website
// (documentation, benchmarking, NAT64/6to4/Teredo, which can wrap an internal IPv4 address).
const BLOCKED_V4 = [
  '0.0.0.0/8', // "this network"; 0.0.0.0 reaches localhost on Linux
  '10.0.0.0/8', // private
  '100.64.0.0/10', // carrier-grade NAT, often internal on clouds
  '127.0.0.0/8', // loopback: our own machine
  '169.254.0.0/16', // link-local, includes the cloud metadata server 169.254.169.254
  '172.16.0.0/12', // private
  '192.168.0.0/16', // private
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved, includes 255.255.255.255
  '192.0.0.0/24', // IETF protocol assignments
  '192.0.2.0/24', // documentation
  '198.18.0.0/15', // benchmarking
  '198.51.100.0/24', // documentation
  '203.0.113.0/24', // documentation
].map((cidr) => ipaddr.IPv4.parseCIDR(cidr))

const BLOCKED_V6 = [
  '::/128', // unspecified
  '::1/128', // loopback
  '::/96', // old "IPv4-compatible" form, e.g. ::7f00:1
  'fc00::/7', // unique local (private)
  'fe80::/10', // link-local
  'ff00::/8', // multicast
  '64:ff9b::/96', // NAT64: wraps an IPv4 address
  '64:ff9b:1::/48', // local NAT64
  '2002::/16', // 6to4: wraps an IPv4 address
  '2001::/32', // Teredo: wraps an IPv4 address
  '2001:db8::/32', // documentation
  '100::/64', // discard
].map((cidr) => ipaddr.IPv6.parseCIDR(cidr))

export function isBlockedAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return true
  let ip = ipaddr.parse(address)

  // ::ffff:127.0.0.1 is 127.0.0.1 in IPv6 clothing: unwrap it and check it as IPv4
  if (ip instanceof ipaddr.IPv6 && ip.isIPv4MappedAddress()) ip = ip.toIPv4Address()

  const inBlockedRange =
    ip instanceof ipaddr.IPv4
      ? BLOCKED_V4.some((range) => ip.match(range))
      : BLOCKED_V6.some((range) => (ip as ipaddr.IPv6).match(range))

  // Second layer: ipaddr.js must also call it plain public "unicast". Anything it knows as
  // special (loopback, private, reserved, …) is refused even if the list above missed it.
  return inBlockedRange || ip.range() !== 'unicast'
}

export async function checkTarget(
  url: URL,
  resolve: Resolver,
  signal: AbortSignal,
): Promise<CheckedTarget> {
  const hostname = url.hostname.replace(/^\[(.*)\]$/, '$1')

  // An IP in the URL is checked as it is; a name is resolved first
  const addresses: ResolvedAddress[] = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) === 6 ? 6 : 4 }]
    : await abortable(resolveOrFail(resolve, hostname), signal)

  // ANY bad address fails the scan. A name can have several; if we only checked the first, an
  // attacker could list a public address first and 127.0.0.1 second.
  const blocked = addresses.find(({ address }) => isBlockedAddress(address))
  if (blocked) {
    // Logged only: the client never learns which address was blocked
    throw new ScanTargetError('NOT_ALLOWED', `blocked address ${blocked.address} for ${hostname}`)
  }

  const [chosen] = addresses
  if (!chosen) throw new ScanTargetError('UNREACHABLE', `${hostname} has no addresses`)
  return { url, hostname, address: chosen.address, family: chosen.family }
}

async function resolveOrFail(resolve: Resolver, hostname: string): Promise<ResolvedAddress[]> {
  try {
    return await resolve(hostname)
  } catch {
    throw new ScanTargetError('UNREACHABLE', `cannot resolve ${hostname}`)
  }
}

// ─── Step 4: connect to the address we checked, not to the name again ───────────────────────

// DNS rebinding: a hostile DNS server answers "8.8.8.8" while we check, then "127.0.0.1" a moment
// later when the HTTP client looks the name up again. This lookup never asks DNS again: it always
// hands back the address that already passed the checks.
export function pinnedLookup(hostname: string, address: string, family: 4 | 6): LookupFunction {
  return (requested, options, callback) => {
    if (requested !== hostname) {
      callback(new Error(`unexpected lookup for ${requested}`), '', 0)
      return
    }
    // Node asks for a list when it tries IPv4 and IPv6 in parallel (autoSelectFamily)
    if (options.all) callback(null, [{ address, family }])
    else callback(null, address, family)
  }
}

// The real sender: one GET over plain http/https, headers only
export const sendRequest: Sender = (target, signal) =>
  new Promise((resolve, reject) => {
    const client = target.url.protocol === 'https:' ? https : http
    const request = client.request(
      {
        // The hostname, not the IP: Node uses it for the Host header and checks the TLS
        // certificate against it. The connection itself goes to target.address via the lookup.
        hostname: target.hostname,
        port: target.url.port || undefined,
        path: target.url.pathname + target.url.search,
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
        lookup: pinnedLookup(target.hostname, target.address, target.family),
        // SNI: tells the server which site's certificate to send (not allowed to be an IP)
        servername: isIP(target.hostname) ? undefined : target.hostname,
        // No shared connection pool: a pooled socket could belong to another address
        agent: false,
        signal,
      },
      (response) => {
        // ─── Step 6: headers only ───
        // We never read the body: 0 bytes, so a huge or endless page costs us nothing
        response.destroy()
        resolve({ status: response.statusCode ?? 0, headers: response.headers })
      },
    )
    request.on('error', reject)
    request.end()
  })

// ─── Steps 5 and 6: redirects and the time limit ─────────────────────────────────────────────

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export interface FetchResult {
  finalUrl: string
  status: number
  headers: http.IncomingHttpHeaders
}

export async function fetchHeadersSafely(
  rawUrl: string,
  resolve: Resolver = systemResolver,
  send: Sender = sendRequest,
): Promise<FetchResult> {
  // One clock for everything: DNS, every hop, every connection
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS)
  let url = parseTarget(rawUrl)

  try {
    for (let redirects = 0; ; redirects++) {
      // Every hop gets steps 1–4 again: a public site may redirect to http://169.254.169.254
      const target = await checkTarget(url, resolve, signal)
      const response = await send(target, signal)

      const location = response.headers.location
      if (!REDIRECT_STATUSES.has(response.status) || typeof location !== 'string') {
        return { finalUrl: url.href, status: response.status, headers: response.headers }
      }
      if (redirects === MAX_REDIRECTS) {
        throw new ScanTargetError('UNREACHABLE', 'too many redirects')
      }
      // Relative locations ("/login") are resolved against the current URL
      url = parseTarget(resolveLocation(location, url))
    }
  } catch (error) {
    if (signal.aborted) throw new ScanTargetError('TIMEOUT', 'over the time limit')
    if (error instanceof ScanTargetError) throw error
    // Connection refused, TLS failure, reset …: no internal details leave this function
    throw new ScanTargetError(
      'UNREACHABLE',
      error instanceof Error ? error.message : 'request failed',
    )
  }
}

function resolveLocation(location: string, base: URL): string {
  try {
    return new URL(location, base).href
  } catch {
    throw new ScanTargetError('UNREACHABLE', 'bad redirect location')
  }
}

// DNS lookups cannot be cancelled, so stop waiting for them when time is up
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new ScanTargetError('TIMEOUT', 'over the time limit'))
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new ScanTargetError('TIMEOUT', 'over the time limit'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
