import http from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  type CheckedTarget,
  fetchHeadersSafely,
  isBlockedAddress,
  parseTarget,
  pinnedLookup,
  type Resolver,
  type ResolvedAddress,
  ScanTargetError,
  type Sender,
  sendRequest,
} from './ssrf-guard.js'

const PUBLIC_V4 = '93.184.216.34'

// A fake DNS: hostname → addresses. Unknown names fail like a real NXDOMAIN.
function fakeDns(records: Record<string, string[]>) {
  const calls: string[] = []
  const resolve: Resolver = (hostname) => {
    calls.push(hostname)
    const addresses = records[hostname]
    if (!addresses) return Promise.reject(new Error('ENOTFOUND'))
    return Promise.resolve(
      addresses.map((address): ResolvedAddress => ({
        address,
        family: address.includes(':') ? 6 : 4,
      })),
    )
  }
  return { resolve, calls }
}

// A fake web: each call answers the next response in the list and records where it was sent
function fakeWeb(...responses: { status: number; location?: string }[]) {
  const targets: CheckedTarget[] = []
  const send: Sender = (target) => {
    targets.push(target)
    const next = responses[targets.length - 1] ?? { status: 200 }
    const headers = next.location ? { location: next.location } : { server: 'test' }
    return Promise.resolve({ status: next.status, headers })
  }
  return { send, targets }
}

async function failureOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ScanTargetError) return error.reason
    throw error
  }
  return 'NO FAILURE'
}

describe('step 1: parseTarget', () => {
  it.each([
    ['ftp://example.com', 'another scheme'],
    ['file:///etc/passwd', 'a local file'],
    ['javascript:alert(1)', 'a script URL'],
    ['gopher://example.com:70/', 'gopher (classic SSRF trick)'],
    ['http://user:pass@example.com', 'a username and password'],
    ['http://user@example.com', 'a username'],
    ['http://example.com:8080', 'port 8080'],
    ['http://example.com:22', 'port 22 (SSH)'],
    ['https://example.com:6379', 'port 6379 (Redis)'],
    ['not a url', 'text that is not a URL'],
  ])('refuses %s (%s)', (url) => {
    expect(() => parseTarget(url)).toThrow(ScanTargetError)
  })

  it.each([
    'http://example.com',
    'https://example.com',
    'http://example.com:80',
    'https://example.com:443/a?b=c',
  ])('accepts %s', (url) => {
    expect(parseTarget(url).hostname).toBe('example.com')
  })
})

describe('step 3: isBlockedAddress', () => {
  it.each([
    ['127.0.0.1', 'loopback'],
    ['127.255.255.254', 'loopback, end of range'],
    ['10.0.0.1', 'private 10/8'],
    ['172.16.0.1', 'private 172.16/12, start'],
    ['172.31.255.255', 'private 172.16/12, end'],
    ['192.168.1.1', 'private 192.168/16'],
    ['100.64.0.1', 'carrier-grade NAT'],
    ['169.254.169.254', 'cloud metadata server'],
    ['0.0.0.0', '"this network"'],
    ['224.0.0.1', 'multicast'],
    ['240.0.0.1', 'reserved'],
    ['255.255.255.255', 'broadcast'],
    ['::1', 'IPv6 loopback'],
    ['::', 'IPv6 unspecified'],
    ['fc00::1', 'IPv6 unique local'],
    ['fd12:3456::1', 'IPv6 unique local (fd)'],
    ['fe80::1', 'IPv6 link-local'],
    ['::ffff:127.0.0.1', 'IPv4-mapped loopback'],
    ['::ffff:7f00:1', 'IPv4-mapped loopback, hex form'],
    ['::ffff:169.254.169.254', 'IPv4-mapped metadata server'],
    ['::7f00:1', 'IPv4-compatible loopback'],
    ['64:ff9b::7f00:1', 'NAT64 wrapping 127.0.0.1'],
    ['198.18.0.1', 'benchmarking'],
    ['ff02::1', 'IPv6 multicast'],
    ['not-an-ip', 'garbage'],
  ])('blocks %s (%s)', (address) => {
    expect(isBlockedAddress(address)).toBe(true)
  })

  it.each([
    [PUBLIC_V4, 'public IPv4'],
    ['8.8.8.8', 'public IPv4'],
    ['172.32.0.1', 'just outside 172.16/12'],
    ['2606:4700:4700::1111', 'public IPv6'],
  ])('allows %s (%s)', (address) => {
    expect(isBlockedAddress(address)).toBe(false)
  })
})

describe('step 3: the second layer (must be plain public unicast)', () => {
  // None of these are in the explicit lists. Only the ipaddr.js range check catches them,
  // which is why the guard does not rely on a hand-written list alone.
  it.each([
    ['::ffff:0:7f00:1', 'IPv4-translated form of 127.0.0.1'],
    ['fec0::1', 'old IPv6 site-local (private) range'],
    ['192.88.99.1', 'old 6to4 relay range'],
  ])('blocks %s (%s)', (address) => {
    expect(isBlockedAddress(address)).toBe(true)
  })
})

describe('fetchHeadersSafely (fake DNS and fake web)', () => {
  it('refuses http://localhost without sending anything', async () => {
    const dns = fakeDns({ localhost: ['127.0.0.1', '::1'] })
    const web = fakeWeb()
    expect(await failureOf(fetchHeadersSafely('http://localhost', dns.resolve, web.send))).toBe(
      'NOT_ALLOWED',
    )
    expect(web.targets).toHaveLength(0)
  })

  it.each([
    'http://169.254.169.254/computeMetadata/v1/',
    'http://10.0.0.1',
    'http://2130706433', // 127.0.0.1 as one decimal number
    'http://0x7f.0.0.1', // 127.0.0.1 with a hex first part
    'http://017700000001', // 127.0.0.1 in octal
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
  ])('refuses %s (an IP in the URL is checked without DNS)', async (url) => {
    const dns = fakeDns({})
    const web = fakeWeb()
    expect(await failureOf(fetchHeadersSafely(url, dns.resolve, web.send))).toBe('NOT_ALLOWED')
    expect(dns.calls).toHaveLength(0)
    expect(web.targets).toHaveLength(0)
  })

  it('refuses a name with one public and one private address', async () => {
    const dns = fakeDns({ 'mixed.example': [PUBLIC_V4, '10.0.0.5'] })
    const web = fakeWeb()
    expect(await failureOf(fetchHeadersSafely('http://mixed.example', dns.resolve, web.send))).toBe(
      'NOT_ALLOWED',
    )
    expect(web.targets).toHaveLength(0)
  })

  it('allows a public address and connects to exactly that address, keeping the hostname', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4] })
    const web = fakeWeb({ status: 200 })
    const result = await fetchHeadersSafely('https://example.com/page', dns.resolve, web.send)

    expect(result.finalUrl).toBe('https://example.com/page')
    expect(web.targets[0]).toMatchObject({ hostname: 'example.com', address: PUBLIC_V4, family: 4 })
  })

  it('asks DNS once per hop: a later, different answer (rebinding) is never used', async () => {
    let answer = PUBLIC_V4
    const resolve: Resolver = () => {
      const now = answer
      answer = '127.0.0.1' // a rebinding DNS server changes its answer after the first question
      return Promise.resolve([{ address: now, family: 4 }])
    }
    const web = fakeWeb({ status: 200 })
    await fetchHeadersSafely('http://rebind.example', resolve, web.send)
    expect(web.targets.map((target) => target.address)).toEqual([PUBLIC_V4])
  })

  it('refuses a redirect from a public site to a private address', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4] })
    const web = fakeWeb({ status: 302, location: 'http://169.254.169.254/latest/meta-data/' })
    expect(await failureOf(fetchHeadersSafely('http://example.com', dns.resolve, web.send))).toBe(
      'NOT_ALLOWED',
    )
    expect(web.targets).toHaveLength(1)
  })

  it('refuses a redirect to a name that resolves to a private address', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4], 'internal.example': ['192.168.0.10'] })
    const web = fakeWeb({ status: 301, location: 'http://internal.example/' })
    expect(await failureOf(fetchHeadersSafely('http://example.com', dns.resolve, web.send))).toBe(
      'NOT_ALLOWED',
    )
  })

  it('refuses a redirect to another scheme or port', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4] })
    for (const location of ['file:///etc/passwd', 'http://example.com:8080/']) {
      const web = fakeWeb({ status: 302, location })
      expect(await failureOf(fetchHeadersSafely('http://example.com', dns.resolve, web.send))).toBe(
        'NOT_ALLOWED',
      )
    }
  })

  it('follows a relative redirect and reports the final URL', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4] })
    const web = fakeWeb({ status: 301, location: '/home' }, { status: 200 })
    const result = await fetchHeadersSafely('http://example.com', dns.resolve, web.send)
    expect(result.finalUrl).toBe('http://example.com/home')
  })

  it('follows 3 redirects but not a 4th', async () => {
    const dns = fakeDns({ 'example.com': [PUBLIC_V4] })
    const hop = (n: number) => ({ status: 302, location: `/hop${n}` })

    const threeHops = fakeWeb(hop(1), hop(2), hop(3), { status: 200 })
    const ok = await fetchHeadersSafely('http://example.com', dns.resolve, threeHops.send)
    expect(ok.finalUrl).toBe('http://example.com/hop3')

    const fourHops = fakeWeb(hop(1), hop(2), hop(3), hop(4))
    expect(
      await failureOf(fetchHeadersSafely('http://example.com', dns.resolve, fourHops.send)),
    ).toBe('UNREACHABLE')
  })

  it('reports a name that does not resolve as unreachable', async () => {
    const dns = fakeDns({})
    expect(
      await failureOf(fetchHeadersSafely('http://nope.example', dns.resolve, fakeWeb().send)),
    ).toBe('UNREACHABLE')
  })

  it(
    'stops after 5 seconds in total, for a hanging site and for hanging DNS',
    { timeout: 10_000 },
    async () => {
      const dns = fakeDns({ 'slow.example': [PUBLIC_V4] })
      // Never answers, but gives up when the signal fires (like the real sender)
      const hangingSite: Sender = (_target, signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted'))),
        )
      const hangingDns: Resolver = () => new Promise(() => {})

      const started = Date.now()
      const [site, dnsResult] = await Promise.all([
        failureOf(fetchHeadersSafely('http://slow.example', dns.resolve, hangingSite)),
        failureOf(fetchHeadersSafely('http://slow.example', hangingDns, fakeWeb().send)),
      ])
      expect([site, dnsResult]).toEqual(['TIMEOUT', 'TIMEOUT'])
      expect(Date.now() - started).toBeLessThan(6000)
    },
  )
})

// The addresses an attacker would aim at when SecureScan runs on AWS Lambda (phase 7b).
// None needs a special rule: they are loopback or link-local, which the guard always refuses.
describe('AWS internal addresses', () => {
  it.each([
    // Lambda Runtime API: hands out the next request and its event, on loopback port 9001
    ['Lambda Runtime API', '127.0.0.1', 'http://127.0.0.1:9001/2018-06-01/runtime/invocation/next'],
    // EC2 instance metadata service (IMDS): instance details and role credentials
    ['EC2 metadata', '169.254.169.254', 'http://169.254.169.254/latest/meta-data/iam/'],
    // Container credentials endpoint: temporary AWS keys for the function's role
    ['container credentials', '169.254.170.2', 'http://169.254.170.2/v2/credentials/x'],
  ])('refuses the %s (%s)', async (_name, address, url) => {
    expect(isBlockedAddress(address)).toBe(true)

    // Written as an IP in the URL
    const web = fakeWeb()
    expect(await failureOf(fetchHeadersSafely(url, fakeDns({}).resolve, web.send))).toBe(
      'NOT_ALLOWED',
    )
    // Hidden behind a harmless-looking name on an allowed port
    const dns = fakeDns({ 'innocent.example': [address] })
    expect(
      await failureOf(fetchHeadersSafely('http://innocent.example/', dns.resolve, web.send)),
    ).toBe('NOT_ALLOWED')
    // And as the target of a redirect from a public site
    const redirectDns = fakeDns({ 'public.example': [PUBLIC_V4] })
    const redirectWeb = fakeWeb({ status: 302, location: `http://${address}/` })
    expect(
      await failureOf(
        fetchHeadersSafely('http://public.example/', redirectDns.resolve, redirectWeb.send),
      ),
    ).toBe('NOT_ALLOWED')

    // Nothing was ever sent to the internal address
    expect(web.targets).toHaveLength(0)
    expect(redirectWeb.targets.map((target) => target.address)).toEqual([PUBLIC_V4])
  })

  it('refuses the IPv6 EC2 metadata address (fd00:ec2::254)', () => {
    expect(isBlockedAddress('fd00:ec2::254')).toBe(true)
  })
})

describe('step 4: pinnedLookup', () => {
  it('always answers with the checked address, in both callback forms', () => {
    const lookup = pinnedLookup('example.com', PUBLIC_V4, 4)
    lookup('example.com', {}, (error, address, family) => {
      expect(error).toBeNull()
      expect([address, family]).toEqual([PUBLIC_V4, 4])
    })
    lookup('example.com', { all: true }, (error, addresses) => {
      expect(error).toBeNull()
      expect(addresses).toEqual([{ address: PUBLIC_V4, family: 4 }])
    })
  })

  it('refuses to look up any other name', () => {
    const lookup = pinnedLookup('example.com', PUBLIC_V4, 4)
    lookup('evil.example', {}, (error) => {
      expect(error).toBeInstanceOf(Error)
    })
  })
})

describe('sendRequest (real HTTP to a local test server)', () => {
  let server: http.Server
  let port: number
  let seenHost: string | undefined

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      seenHost = request.headers.host
      response.writeHead(200, { 'x-test': 'hello' })
      // An endless body: the sender must return after the headers without reading this
      const timer = setInterval(() => response.write('x'.repeat(64 * 1024)), 5)
      response.on('close', () => clearInterval(timer))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  it('connects to the pinned address, sends the original Host, and skips the body', async () => {
    // "pinned.invalid" does not exist in real DNS: the request can only work because the
    // pinned lookup supplies the address. (127.0.0.1 is only possible here because this test
    // calls the sender directly; fetchHeadersSafely would refuse it.)
    const target: CheckedTarget = {
      url: new URL(`http://pinned.invalid:${port}/path`),
      hostname: 'pinned.invalid',
      address: '127.0.0.1',
      family: 4,
    }
    const response = await sendRequest(target, AbortSignal.timeout(2000))
    expect(response.status).toBe(200)
    expect(response.headers['x-test']).toBe('hello')
    expect(seenHost).toBe(`pinned.invalid:${port}`)
  })
})
