import { fetch as undiciFetch, Socks5ProxyAgent } from 'undici'
import type { RequestInit as UndiciRequestInit } from 'undici'

import { asFreeFetch } from './http'
import {
  mergeRequestInit,
  toFetchUrl
} from './socks-fetch-util'
import {
  hostnameUsesSocksProxy,
  isSocksEnvConfigured,
  resolveSocksProxyHosts
} from './socks-hosts'

export {
  DEFAULT_SOCKS_PROXY_HOSTS,
  hostnameUsesSocksProxy,
  isSocksEnvConfigured,
  resolveSocksProxyHosts
} from './socks-hosts'

/** Align with `SourcesImpl` pageHttp timeout (`fetchAsset`). */
export const SOCKS_CONNECT_TIMEOUT_MS = 30_000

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
  if (!user || !password) return undefined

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

export type SocksRoutedFetchOptions = {
  /** Full SOCKS URL, e.g. `socks5://user:pass@amsterdam.nl.socks.nordhold.net:1080`. */
  proxyUrl: string
  /** Listed hosts and their subdomains use the proxy. */
  hostnames: readonly string[]
  /** Direct fetch for non-matching hosts. */
  baseFetch?: typeof fetch
  /** Test hook — avoids constructing `Socks5ProxyAgent` in unit tests. */
  createProxiedFetch?: (proxyUrl: string, baseFetch: typeof fetch) => typeof fetch
}

/**
 * Build a fetch that sends matching hostnames through SOCKS5 (Node / Coolify).
 *
 * HttpClient injects this as ofetch's `fetch`. `request()` / `fetchAsset` also
 * use it — do not put `dispatcher` only on `ofetch.create()`, or image GETs skip
 * the proxy. Proxied calls use undici `Socks5ProxyAgent` as `dispatcher`.
 */
export function createSocksRoutedFetch(options: SocksRoutedFetchOptions): typeof fetch {
  const base = asFreeFetch(options.baseFetch ?? globalThis.fetch)
  const hostnames = options.hostnames.map(host => host.toLowerCase())
  const proxiedFetch = options.createProxiedFetch
    ? options.createProxiedFetch(options.proxyUrl, base)
    : createUndiciSocksFetch(options.proxyUrl)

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
      return proxiedFetch(requestUrl, requestInit)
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

function createUndiciSocksFetch(proxyUrl: string): typeof fetch {
  const normalized = normalizeSocksProxyUrl(proxyUrl)
  const agents = new Map<string, Socks5ProxyAgent>()

  const agentFor = (hostname: string): Socks5ProxyAgent => {
    const existing = agents.get(hostname)
    if (existing) return existing
    const agent = new Socks5ProxyAgent(normalized, {
      connectTimeout: SOCKS_CONNECT_TIMEOUT_MS
    })
    agents.set(hostname, agent)
    return agent
  }

  return asFreeFetch((input: RequestInfo | URL, init?: RequestInit) => {
    const url = toFetchUrl(input)
    const hostname = new URL(url).hostname.toLowerCase()
    const merged = mergeRequestInit(input, init)
    // Same undici module as Socks5ProxyAgent. Cast: undici Response ≠ DOM Response.
    // One agent per destination host — a shared agent reuses the WeebCentral
    // CONNECT tunnel for official.lowee.us and returns weebcentral.com/404 HTML.
    return undiciFetch(url, toUndiciInit(merged, agentFor(hostname))) as unknown as Promise<Response>
  })
}

/**
 * Read `SOURCE_SOCKS_PROXY_*` and return a hostname-routed fetch.
 * Throws when SOCKS env is set but incomplete, non-Node, or the agent rejects the URL.
 */
export function resolveFetchFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): typeof fetch | undefined {
  if (!isSocksEnvConfigured(env)) return undefined

  if (typeof process === 'undefined' || !process.versions?.node) {
    throw new Error('[sources] SOCKS proxy env is set but SOCKS requires Node (Coolify ingest)')
  }

  const proxyUrl = resolveSocksProxyUrl(env)
  if (!proxyUrl) {
    throw new Error(
      '[sources] SOURCE_SOCKS_PROXY_* is set but incomplete (need URL or HOST+USER+PASSWORD)'
    )
  }

  const hostnames = resolveSocksProxyHosts(env)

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

/** Non-secret SOCKS config for health checks / startup logs. Does not open a tunnel. */
export function getSocksProxyStatus(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): SocksProxyStatus {
  if (!isSocksEnvConfigured(env)) {
    return { enabled: false }
  }

  const proxyUrl = resolveSocksProxyUrl(env)
  if (!proxyUrl) {
    return { enabled: false, invalidUrl: true }
  }

  return {
    enabled: true,
    endpoint: describeSocksProxyUrl(proxyUrl),
    hostnames: resolveSocksProxyHosts(env)
  }
}
