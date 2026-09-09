import { asFreeFetch } from './http'

/** Hostnames routed through SOCKS when {@link resolveFetchFromEnv} is used. */
export const DEFAULT_SOCKS_PROXY_HOSTS = [
  'weebcentral.com',
  'cdn.weebcentral.com',
  'flamecomics.xyz',
  'cdn.flamecomics.xyz'
] as const

export type SocksRoutedFetchOptions = {
  /** Full SOCKS URL, e.g. `socks5://user:pass@amsterdam.nl.socks.nordhold.net:1080`. */
  proxyUrl: string
  /** Lowercase hostnames (exact match) that use the proxy. */
  hostnames: readonly string[]
  /** Direct fetch for non-matching hosts and as the proxied transport base. */
  baseFetch?: typeof fetch
  /** Test hook — avoids loading `socks-proxy-agent` in unit tests. */
  createProxiedFetch?: (proxyUrl: string, baseFetch: typeof fetch) => typeof fetch
}

/**
 * Return true when `hostname` should use the configured SOCKS proxy.
 */
export function hostnameUsesSocksProxy(
  hostname: string,
  hostnames: readonly string[]
): boolean {
  const normalized = hostname.toLowerCase()
  return hostnames.some(host => host.toLowerCase() === normalized)
}

function parseHostList(raw: string | undefined): readonly string[] | undefined {
  if (!raw?.trim()) return undefined
  const hosts = raw
    .split(',')
    .map(part => part.trim().toLowerCase())
    .filter(Boolean)
  return hosts.length > 0 ? hosts : undefined
}

/**
 * Build a fetch that sends matching hostnames through SOCKS5 (Node / Coolify).
 * Other hosts use `baseFetch` unchanged.
 */
export function createSocksRoutedFetch(options: SocksRoutedFetchOptions): typeof fetch {
  const base = asFreeFetch(options.baseFetch ?? globalThis.fetch)
  const hostnames = options.hostnames.map(host => host.toLowerCase())
  let proxiedFetch: typeof fetch | null = null
  let proxiedFetchPromise: Promise<typeof fetch> | null = null

  const getProxiedFetch = async (): Promise<typeof fetch> => {
    if (proxiedFetch) return proxiedFetch
    if (options.createProxiedFetch) {
      proxiedFetch = options.createProxiedFetch(options.proxyUrl, base)
      return proxiedFetch
    }
    if (!proxiedFetchPromise) {
      proxiedFetchPromise = createNodeSocksFetch(options.proxyUrl, base)
    }
    proxiedFetch = await proxiedFetchPromise
    return proxiedFetch
  }

  return asFreeFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url

    let hostname: string
    try {
      hostname = new URL(url).hostname
    } catch {
      return base(input, init)
    }

    if (hostnameUsesSocksProxy(hostname, hostnames)) {
      const proxied = await getProxiedFetch()
      return proxied(input, init)
    }
    return base(input, init)
  })
}

async function createNodeSocksFetch(
  proxyUrl: string,
  baseFetch: typeof fetch
): Promise<typeof fetch> {
  const { SocksProxyAgent } = await import('socks-proxy-agent')
  const agent = new SocksProxyAgent(proxyUrl)
  return asFreeFetch((input: RequestInfo | URL, init?: RequestInit) => {
    return baseFetch(input, {
      ...init,
      // Node 22 fetch (undici) accepts `dispatcher` for proxy agents.
      dispatcher: agent
    } as RequestInit)
  })
}

/**
 * Read `SOURCE_SOCKS_PROXY_URL` (+ optional `SOURCE_SOCKS_PROXY_HOSTS`) and return
 * a hostname-routed fetch, or `undefined` when unset / non-Node.
 */
export function resolveFetchFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): typeof fetch | undefined {
  const proxyUrl = env.SOURCE_SOCKS_PROXY_URL?.trim()
  if (!proxyUrl) return undefined

  if (typeof process === 'undefined' || !process.versions?.node) {
    console.warn('[sources] SOURCE_SOCKS_PROXY_URL is set but SOCKS proxy requires Node (Coolify ingest)')
    return undefined
  }

  const hostnames = parseHostList(env.SOURCE_SOCKS_PROXY_HOSTS)
    ?? DEFAULT_SOCKS_PROXY_HOSTS

  return createSocksRoutedFetch({ proxyUrl, hostnames })
}
