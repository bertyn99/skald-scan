import { fetch as undiciFetch, Socks5ProxyAgent } from 'undici'
import type { RequestInit as UndiciRequestInit } from 'undici'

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
    if (merged.body === undefined && input.body) merged.body = input.body
  }
  return merged
}

/**
 * Normalize a SOCKS URL for undici `Socks5ProxyAgent`.
 *
 * The agent only accepts `socks5:` / `socks:` (not `socks5h:`). Remote DNS is
 * built in — hostnames are sent to the proxy as domain names.
 */
export function normalizeSocksProxyUrl(url: string): string {
  let trimmed = url.trim()
  // Coolify users often paste `socks5:user:pass@host:1080` (missing `//`).
  if (/^socks5h?:[^/]/i.test(trimmed)) {
    trimmed = trimmed.replace(/^socks5h?:/i, (scheme) => `${scheme}//`)
  }
  if (/^socks5h:\/\//i.test(trimmed)) {
    return trimmed.replace(/^socks5h:\/\//i, 'socks5://')
  }
  if (/^socks5:\/\//i.test(trimmed)) return trimmed
  if (/^socks:\/\//i.test(trimmed)) {
    return trimmed.replace(/^socks:\/\//i, 'socks5://')
  }
  return `socks5://${trimmed}`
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

  return `socks5://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}`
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
  /** Direct fetch for non-matching hosts. */
  baseFetch?: typeof fetch
  /** Test hook — avoids constructing `Socks5ProxyAgent` in unit tests. */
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
 * Other hosts use `baseFetch` unchanged. ofetch keeps using this as its
 * `fetch` implementation; proxied calls go through undici `Socks5ProxyAgent`.
 */
export function createSocksRoutedFetch(options: SocksRoutedFetchOptions): typeof fetch {
  const base = asFreeFetch(options.baseFetch ?? globalThis.fetch)
  const hostnames = options.hostnames.map(host => host.toLowerCase())
  let proxiedFetch: typeof fetch | null = null

  const getProxiedFetch = (): typeof fetch => {
    if (proxiedFetch) return proxiedFetch
    if (options.createProxiedFetch) {
      proxiedFetch = options.createProxiedFetch(options.proxyUrl, base)
      return proxiedFetch
    }
    proxiedFetch = createUndiciSocksFetch(options.proxyUrl)
    return proxiedFetch
  }

  return asFreeFetch((input: RequestInfo | URL, init?: RequestInit) => {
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

    // undici ignores `dispatcher` when the first argument is a Request.
    const requestInit = mergeRequestInit(input, init)
    const requestUrl = toFetchUrl(input)

    if (hostnameUsesSocksProxy(hostname, hostnames)) {
      return getProxiedFetch()(requestUrl, requestInit)
    }
    return base(requestUrl, requestInit)
  })
}

function headersToUndici(headers?: HeadersInit): UndiciRequestInit['headers'] {
  if (!headers) return undefined
  if (headers instanceof Headers) {
    const out: [string, string][] = []
    headers.forEach((value, key) => {
      out.push([key, value])
    })
    return out
  }
  return headers
}

function toUndiciInit(init: RequestInit, dispatcher: Socks5ProxyAgent): UndiciRequestInit {
  return {
    method: init.method,
    headers: headersToUndici(init.headers),
    body: init.body as UndiciRequestInit['body'],
    redirect: init.redirect,
    signal: init.signal ?? undefined,
    dispatcher
  }
}

/**
 * ofetch's Node proxy path is `dispatcher` + an undici Dispatcher
 * (https://github.com/unjs/ofetch#nodejs-proxy).
 * SOCKS5 is `Socks5ProxyAgent`, not HTTP `ProxyAgent` and not `socks-proxy-agent`.
 */
function createUndiciSocksFetch(proxyUrl: string): typeof fetch {
  const agent = new Socks5ProxyAgent(normalizeSocksProxyUrl(proxyUrl), {
    connectTimeout: 15_000
  })
  return asFreeFetch((input: RequestInfo | URL, init?: RequestInit) => {
    const url = toFetchUrl(input)
    const merged = mergeRequestInit(input, init)
    // Same undici module as Socks5ProxyAgent. Cast: undici Response ≠ DOM Response.
    return undiciFetch(url, toUndiciInit(merged, agent)) as unknown as Promise<Response>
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
