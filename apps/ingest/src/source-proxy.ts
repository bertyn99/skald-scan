import { timingSafeEqual } from 'node:crypto'

import {
  hostnameUsesSocksProxy,
  INGEST_SOURCE_PROXY_HEADER,
  resolveSocksProxyHosts,
  type IngestSourceProxyRequest
} from '@skald-scan/sources'

const MAX_PROXY_BYTES = 20 * 1024 * 1024
const PROXY_TIMEOUT_MS = 30_000
const MAX_PROXY_REDIRECTS = 5

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {})
    return null
  }
  if (!response.body) {
    return new Uint8Array(0)
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export function sourceProxySecretsMatch(expected: string, provided: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(provided)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function assertSourceProxyTarget(
  rawUrl: string,
  hostnames: readonly string[]
): URL {
  const parsed = new URL(rawUrl)
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  if (parsed.protocol === 'http:') {
    if (!local) {
      throw new Error('source-proxy only allows https (or http://localhost)')
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error('source-proxy only allows https')
  }
  if (!hostnameUsesSocksProxy(parsed.hostname, hostnames)) {
    throw new Error(`source-proxy host not allowed: ${parsed.hostname}`)
  }
  return parsed
}

function hopHeaders(headers: Record<string, string>): Record<string, string> {
  const blocked = new Set(['authorization', 'host', 'connection', 'content-length', 'cookie'])
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (blocked.has(key.toLowerCase())) continue
    out[key] = value
  }
  return out
}

export async function proxySourceRequest(
  body: IngestSourceProxyRequest,
  sourceFetch: typeof fetch,
  hostnames: readonly string[]
): Promise<Response> {
  const method = (body.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    return Response.json({ message: 'method not allowed' }, { status: 405 })
  }

  let target: URL
  try {
    target = assertSourceProxyTarget(body.url, hostnames)
  } catch (err) {
    return Response.json(
      { message: err instanceof Error ? err.message : 'invalid url' },
      { status: 403 }
    )
  }

  let upstream: Response | null = null
  let currentTarget = target
  const forwardHeaders = hopHeaders(body.headers ?? {})

  for (let hop = 0; hop <= MAX_PROXY_REDIRECTS; hop++) {
    const res = await sourceFetch(currentTarget.href, {
      method,
      headers: forwardHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS)
    })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) {
        upstream = res
        break
      }
      try {
        currentTarget = assertSourceProxyTarget(new URL(location, currentTarget).href, hostnames)
      } catch (err) {
        await res.body?.cancel().catch(() => {})
        return Response.json(
          { message: err instanceof Error ? err.message : 'redirect blocked' },
          { status: 403 }
        )
      }
      await res.body?.cancel().catch(() => {})
      continue
    }
    upstream = res
    break
  }

  if (!upstream) {
    return Response.json({ message: 'too many redirects' }, { status: 502 })
  }

  const bytes = await readResponseWithLimit(upstream, MAX_PROXY_BYTES)
  if (!bytes) {
    return Response.json({ message: 'upstream body too large' }, { status: 502 })
  }

  const headers = new Headers()
  const contentType = upstream.headers.get('content-type')
  if (contentType) headers.set('content-type', contentType)
  headers.set(INGEST_SOURCE_PROXY_HEADER, '1')

  const isNullBodyStatus = method === 'HEAD' || upstream.status === 204 || upstream.status === 304
  return new Response(isNullBodyStatus ? null : Buffer.from(bytes), {
    status: upstream.status,
    statusText: upstream.statusText,
    headers
  })
}

export function sourceProxyHostnames(
  env: Record<string, string | undefined> = process.env
): readonly string[] {
  return resolveSocksProxyHosts(env)
}
