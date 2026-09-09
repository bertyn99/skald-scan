import http from 'node:http'
import https from 'node:https'
import type { RequestOptions } from 'node:https'

import { asFreeFetch } from './http'

function toFetchUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

function mergeRequestInit(input: RequestInfo | URL, init?: RequestInit): RequestInit {
  const merged: RequestInit = { ...init }
  if (input instanceof Request) {
    if (!merged.method) merged.method = input.method
    if (!merged.headers) merged.headers = input.headers
    if (!merged.signal) merged.signal = input.signal
    if (!merged.redirect) merged.redirect = input.redirect
  }
  return merged
}

/**
 * Normalize a SOCKS URL for Nord-style proxies. Uses `socks5h` so hostnames
 * resolve on the proxy (required for many HTTPS targets through SOCKS).
 */
export function normalizeSocksProxyUrl(url: string): string {
  let trimmed = url.trim()
  // Coolify users often paste `socks5:user:pass@host:1080` (missing `//`).
  if (/^socks5h?:[^/]/i.test(trimmed)) {
    trimmed = trimmed.replace(/^socks5h?:/i, (scheme) => `${scheme}//`)
  }
  if (/^socks5h:\/\//i.test(trimmed)) return trimmed
  if (/^socks5:\/\//i.test(trimmed)) {
    return trimmed.replace(/^socks5:\/\//i, 'socks5h://')
  }
  if (/^socks:\/\//i.test(trimmed)) {
    return trimmed.replace(/^socks:\/\//i, 'socks5h://')
  }
  return `socks5h://${trimmed}`
}

/**
 * Build a SOCKS URL from `SOURCE_SOCKS_PROXY_URL` or discrete host/user/pass env vars.
 */
export function resolveSocksProxyUrl(
  env: Record<string, string | undefined>
): string | undefined {
  const direct = env.SOURCE_SOCKS_PROXY_URL?.trim()
  if (direct) return normalizeSocksProxyUrl(direct)

  const host = env.SOURCE_SOCKS_PROXY_HOST?.trim()
  if (!host) return undefined

  const port = env.SOURCE_SOCKS_PROXY_PORT?.trim() || '1080'
  const user = env.SOURCE_SOCKS_PROXY_USER?.trim()
  const password = env.SOURCE_SOCKS_PROXY_PASSWORD?.trim()
  if (!user || !password) {
    console.warn(
      '[sources] SOURCE_SOCKS_PROXY_HOST is set but SOURCE_SOCKS_PROXY_USER/PASSWORD are missing'
    )
    return undefined
  }

  return `socks5h://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}`
}

/** Redacted proxy endpoint for logs (no credentials). */
export function describeSocksProxyUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const port = parsed.port || '1080'
    return `${parsed.protocol}//${parsed.hostname}:${port}`
  } catch {
    return 'invalid-socks-url'
  }
}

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

    const requestInit = mergeRequestInit(input, init)
    const requestUrl = toFetchUrl(input)

    if (hostnameUsesSocksProxy(hostname, hostnames)) {
      const proxied = await getProxiedFetch()
      return proxied(requestUrl, requestInit)
    }
    return base(requestUrl, requestInit)
  })
}

function headersToRecord(headers?: HeadersInit): http.OutgoingHttpHeaders {
  if (!headers) return {}
  if (headers instanceof Headers) {
    const out: http.OutgoingHttpHeaders = {}
    headers.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(headers)) {
    const out: http.OutgoingHttpHeaders = {}
    for (const [key, value] of headers) {
      out[key] = value
    }
    return out
  }
  return headers
}

function socksNodeRequest(url: string, init: RequestInit, agent: http.Agent): Promise<Response> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const transport = parsed.protocol === 'https:' ? https : http
    const options: RequestOptions = {
      method: init.method ?? 'GET',
      headers: headersToRecord(init.headers),
      agent
    }

    const req = transport.request(url, options, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        const body = Buffer.concat(chunks)
        resolve(new Response(body, {
          status: res.statusCode ?? 502,
          statusText: res.statusMessage ?? '',
          headers: res.headers as HeadersInit
        }))
      })
      res.on('error', reject)
    })

    req.on('error', reject)

    const signal = init.signal
    if (signal) {
      if (signal.aborted) {
        req.destroy()
        reject(signal.reason ?? new Error('Aborted'))
        return
      }
      signal.addEventListener('abort', () => {
        req.destroy()
        reject(signal.reason ?? new Error('Aborted'))
      }, { once: true })
    }

    req.end()
  })
}

async function createNodeSocksFetch(
  proxyUrl: string,
  _baseFetch: typeof fetch
): Promise<typeof fetch> {
  const { SocksProxyAgent } = await import('socks-proxy-agent')
  const agent = new SocksProxyAgent(proxyUrl)
  return asFreeFetch((input: RequestInfo | URL, init?: RequestInit) => {
    const url = toFetchUrl(input)
    const merged = mergeRequestInit(input, init)
    return socksNodeRequest(url, merged, agent)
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
  const proxyUrl = resolveSocksProxyUrl(env)
  if (!proxyUrl) return undefined

  if (typeof process === 'undefined' || !process.versions?.node) {
    console.warn('[sources] SOCKS proxy env is set but SOCKS requires Node (Coolify ingest)')
    return undefined
  }

  const hostnames = parseHostList(env.SOURCE_SOCKS_PROXY_HOSTS)
    ?? DEFAULT_SOCKS_PROXY_HOSTS

  console.info(
    `[sources] SOCKS proxy ${describeSocksProxyUrl(proxyUrl)} → ${hostnames.join(', ')}`
  )

  return createSocksRoutedFetch({ proxyUrl, hostnames })
}

export type SocksProxyStatus = {
  enabled: boolean
  endpoint?: string
  hostnames?: readonly string[]
  invalidUrl?: boolean
}

/** Non-secret SOCKS config for health checks / startup logs. */
export function getSocksProxyStatus(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): SocksProxyStatus {
  const raw = env.SOURCE_SOCKS_PROXY_URL?.trim()
    || env.SOURCE_SOCKS_PROXY_HOST?.trim()
  if (!raw && !env.SOURCE_SOCKS_PROXY_HOST?.trim()) {
    return { enabled: false }
  }

  const proxyUrl = resolveSocksProxyUrl(env)
  if (!proxyUrl) {
    return { enabled: false, invalidUrl: Boolean(raw) }
  }

  const hostnames = parseHostList(env.SOURCE_SOCKS_PROXY_HOSTS)
    ?? DEFAULT_SOCKS_PROXY_HOSTS

  return {
    enabled: true,
    endpoint: describeSocksProxyUrl(proxyUrl),
    hostnames
  }
}
