import { createError, defineEventHandler, getMethod, getHeader, getHeaders, readRawBody, setResponseHeaders, setResponseHeader, appendResponseHeader } from 'h3'
import { useRuntimeConfig } from 'nitropack/runtime'

import { isAllowedBffRequest, normalizeBffApiPath } from '../../utils/bff-allowlist'

const MAX_PROXY_BODY_BYTES = 1_048_576 // 1 MiB
const UPSTREAM_HEADERS_TIMEOUT_MS = 15_000

const DROP_RESPONSE_HEADERS = new Set([
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-allow-credentials',
  'access-control-expose-headers',
  'access-control-max-age',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'set-cookie'
])
const APPEND_HEADERS = new Set(['link', 'vary'])

// Headers we forward from the reader BFF to the dashboard. Anything else is
// dropped to reduce header-injection surface. Critically includes
// Accept-Language so the dashboard can resolve the user's preferred language
// when ?lang= is absent.
const ALLOWED_FORWARD_HEADERS = new Set([
  'authorization',
  'content-type',
  'accept',
  'accept-language',
  'user-agent',
  // Forward Cloudflare request metadata so the dashboard can see the original
  // client IP, country, and request ID for observability + geo-awareness.
  // These are set by Cloudflare on the reader Worker's inbound request.
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'x-forwarded-proto'
])

// Origins allowed to make authenticated cross-origin requests to the reader
// BFF. Populated from runtime config (dashboard + reader canonical URLs) plus
// any configured preview deploys via env.
function buildAllowedOrigins(config: ReturnType<typeof useRuntimeConfig>): string[] {
  const readerUrl = config.public.readerUrl as string | undefined
  const dashboardUrl = config.public.dashboardUrl as string | undefined
  return [
    readerUrl,
    dashboardUrl,
    // comma-separated env override for preview deploys
    process.env.READER_CORS_ALLOW_ORIGINS
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .flatMap(v => v.split(',').map(s => s.trim()))
    .filter(Boolean)
}

function resolveCorsOrigin(reqOrigin: string | null, allowed: string[]): string | null {
  if (reqOrigin && allowed.includes(reqOrigin)) return reqOrigin
  return null
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const dashboardUrl = config.public.dashboardUrl
  const allowedOrigins = buildAllowedOrigins(config)

  const reqOrigin = getHeader(event, 'origin') ?? null
  const corsOrigin = resolveCorsOrigin(reqOrigin, allowedOrigins)
  const corsHeaders: Record<string, string> = {
    // Vary by Origin so caches don't serve one origin's CORS allow-list to another.
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept-Language',
    'Access-Control-Max-Age': '600'
  }
  if (corsOrigin) {
    corsHeaders['Access-Control-Allow-Origin'] = corsOrigin
  }
  setResponseHeaders(event, corsHeaders)

  if (getMethod(event) === 'OPTIONS') {
    return new Response(null, { status: 204 })
  }

  const strippedPath = (event.path || '').replace(/^\/api\/proxy/, '') || '/'
  const apiPath = strippedPath.startsWith('/api')
    ? strippedPath
    : `/api${strippedPath.startsWith('/') ? strippedPath : `/${strippedPath}`}`

  const method = getMethod(event)
  if (!isAllowedBffRequest(method, apiPath)) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const targetUrl = new URL(apiPath, dashboardUrl)
  const expectedPathname = normalizeBffApiPath(apiPath)
  const actualPathname = targetUrl.pathname.length > 1 && targetUrl.pathname.endsWith('/')
    ? targetUrl.pathname.slice(0, -1)
    : targetUrl.pathname
  if (actualPathname !== expectedPathname) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  const target = targetUrl.toString()

  let body: string | undefined
  if (method !== 'GET' && method !== 'HEAD') {
    const contentLengthHeader = getHeader(event, 'content-length')
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
      throw createError({ statusCode: 413, statusMessage: 'Request body too large' })
    }
    const rawBody = await readRawBody(event)
    if (typeof rawBody === 'string' && Buffer.byteLength(rawBody, 'utf8') > MAX_PROXY_BODY_BYTES) {
      throw createError({ statusCode: 413, statusMessage: 'Request body too large' })
    }
    body = rawBody
  }

  // Allowlist forward headers; drop everything else (cookie, cf-*, host, etc.).
  const { host: _host, ...rawHeaders } = getHeaders(event)
  void _host
  const forwardHeaders: Record<string, string> = {}
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (ALLOWED_FORWARD_HEADERS.has(key.toLowerCase()) && typeof value === 'string') {
      forwardHeaders[key] = value
    }
  }

  // Apply timeout only until response headers arrive so streaming bodies
  // (CBZ downloads, large pages) are not truncated mid-stream.
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(new DOMException('Upstream timeout', 'TimeoutError')), UPSTREAM_HEADERS_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(target, {
      method,
      headers: forwardHeaders,
      body,
      signal: controller.signal
    })
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw createError({
      statusCode: isTimeout ? 504 : 502,
      statusMessage: isTimeout ? 'Upstream dashboard timeout' : 'Upstream dashboard unavailable'
    })
  } finally {
    clearTimeout(timeoutId)
  }

  // Forward response headers, dropping CORS, hop-by-hop, content-encoding/length,
  // and Set-Cookie (reader is Bearer-only / clientOnly).
  response.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (DROP_RESPONSE_HEADERS.has(lower)) return
    if (APPEND_HEADERS.has(lower)) {
      appendResponseHeader(event, key, value)
    } else {
      setResponseHeader(event, key, value)
    }
  })

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText
  })
})
