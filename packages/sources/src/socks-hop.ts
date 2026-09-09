import { asFreeFetch } from './http'
import {
  headersToRecord,
  mergeRequestInit,
  toFetchUrl
} from './socks-fetch-util'
import {
  hostnameUsesSocksProxy,
  resolveSocksProxyHosts
} from './socks-hosts'

export const INGEST_SOURCE_PROXY_PATH = '/internal/source-proxy'
export const INGEST_SOURCE_PROXY_HEADER = 'x-skald-source-proxy'

export type IngestSourceHopOptions = {
  ingestOrigin: string
  secret: string
  hostnames: readonly string[]
  baseFetch?: typeof fetch
}

export type IngestSourceProxyRequest = {
  url: string
  method: string
  headers: Record<string, string>
}

/**
 * Worker-safe fetch: matching hosts POST to Coolify ingest, which can use SOCKS.
 * MangaDex and other hosts stay on the isolate's own fetch.
 */
export function createIngestSourceHopFetch(options: IngestSourceHopOptions): typeof fetch {
  const base = asFreeFetch(options.baseFetch ?? globalThis.fetch)
  const origin = options.ingestOrigin.replace(/\/+$/, '')
  const hostnames = options.hostnames.map(host => host.toLowerCase())

  return asFreeFetch(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = toFetchUrl(input)
    let hostname: string
    try {
      hostname = new URL(url).hostname
    } catch {
      return base(input, init)
    }

    if (!hostnameUsesSocksProxy(hostname, hostnames)) {
      return base(toFetchUrl(input), mergeRequestInit(input, init))
    }

    const merged = mergeRequestInit(input, init)
    const body: IngestSourceProxyRequest = {
      url,
      method: merged.method ?? 'GET',
      headers: headersToRecord(merged.headers)
    }

    const response = await base(`${origin}${INGEST_SOURCE_PROXY_PATH}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${options.secret}`,
        accept: '*/*',
        'content-type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: merged.signal
    })

    if (response.headers.get(INGEST_SOURCE_PROXY_HEADER) === '1') {
      return response
    }

    const detail = await response.text().catch(() => '')
    throw new Error(
      `ingest source-proxy ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`
    )
  })
}

/**
 * Dashboard / Worker hop. Unset URL or secret → undefined (direct fetch).
 */
export function resolveIngestSourceHopFetch(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): typeof fetch | undefined {
  const ingestOrigin = env.INGEST_SOURCE_PROXY_URL?.trim()
  const secret = env.INGEST_SOURCE_PROXY_SECRET?.trim()
  if (!ingestOrigin || !secret) return undefined

  return createIngestSourceHopFetch({
    ingestOrigin,
    secret,
    hostnames: resolveSocksProxyHosts(env)
  })
}
