// Shared HTTP helpers for all source providers, powered by ofetch.
//
// Every provider previously duplicated a rawGet/fetchHtml/getJson helper with
// near-identical try/catch + AbortSignal.timeout + SourceError mapping. This
// module centralises that boilerplate while keeping per-provider control over
// headers, timeouts, and error codes.
//
// Design:
// - HttpClient wraps ofetch ($Fetch) with injectable fetch, timeout, headers.
// - fetchText / fetchJson use ofetch's auto-parsing + timeout.
// - request() returns a native Response for providers that need custom error
//   handling (MangaHere's AJAX loop, MangaKakalot's CF-challenge retry).
// - Built-in retry (exponential backoff + jitter) on 429, 5xx, and network
//   errors, with per-domain rate limiting via a sliding-window RateLimiter.
// - Rotating browser User-Agent pool with 8 realistic UAs.
// - buildBrowserHeaders() helper generates Chrome-like request headers.

import { ofetch, type $Fetch, type FetchResponse as OfetchResponse } from 'ofetch'
import { SourceError } from './types'

/**
 * Invoke `fetch` as a free function.
 *
 * Cloudflare Workers host `fetch` throws `Illegal invocation` when called as a
 * method on an unrelated object (`this.fetchFn(url)`). Wrapping keeps `this`
 * from leaking into the runtime fetch, including injected test doubles that
 * mimic that host check.
 */
export function asFreeFetch(fetchImpl: typeof fetch): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => fetchImpl(input, init)) as typeof fetch
}

// ─── Internal helpers ────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// ─── RateLimiter ──────────────────────────────────────────────────────────

/**
 * Sliding-window rate limiter. Keeps a rolling log of dispatch timestamps
 * and delays `acquire()` when the window is full.
 *
 * If `minIntervalMs` > 0, also enforces a minimum gap between dispatches.
 */
export class RateLimiter {
  private timestamps: number[] = []
  private lastDispatch: number = 0

  /**
   * @param permits    Max concurrent requests allowed in the window.
   * @param windowMs   Window duration in milliseconds.
   * @param minIntervalMs  Optional minimum gap between dispatches (default 0).
   */
  constructor(
    private readonly permits: number,
    private readonly windowMs: number,
    private readonly minIntervalMs: number = 0
  ) {}

  /**
   * Wait until a permit is available, then record the dispatch.
   */
  async acquire(): Promise<void> {
    const now = Date.now()

    // Evict entries older than the window.
    const cutoff = now - this.windowMs
    while (this.timestamps.length > 0 && (this.timestamps[0] ?? Infinity) < cutoff) {
      this.timestamps.shift()
    }

    // Wait if the window is full.
    if (this.timestamps.length >= this.permits) {
      const oldest = this.timestamps[0]
      if (oldest !== undefined) {
        const wait = oldest + this.windowMs - now
        if (wait > 0) {
          await sleep(wait)
          return this.acquire()
        }
      }
    }

    // Enforce minimum interval between dispatches.
    if (this.minIntervalMs > 0 && this.lastDispatch > 0) {
      const elapsed = now - this.lastDispatch
      if (elapsed < this.minIntervalMs) {
        await sleep(this.minIntervalMs - elapsed)
        return this.acquire()
      }
    }

    const dispatchTime = Date.now()
    this.timestamps.push(dispatchTime)
    this.lastDispatch = dispatchTime
  }
}

// ─── HttpClient ───────────────────────────────────────────────────────────

export interface HttpClientOptions {
  /** Override the global fetch (for tests / Workers injection). */
  fetch?: typeof fetch
  /** Request timeout in ms. 0 = no timeout. Default 15_000. */
  timeoutMs?: number
  /** Headers merged into every request. */
  headers?: Record<string, string>
  /** Number of retries on 429, 5xx, or network errors. 0 = no retry. Default 2. */
  retry?: number
  /** Base delay between retries in ms (exponential backoff). Default 1000. */
  retryDelayMs?: number
}

/**
 * HTTP client wrapping ofetch with injectable fetch, timeout, and header defaults.
 *
 * Uses ofetch for transport — gives us automatic timeout, response parsing,
 * and edge-runtime compatibility. The `get()` method handles retries with
 * exponential backoff + jitter on 429, 5xx, and network failures. Per-domain
 * rate limiters can be registered via `setRateLimit()`.
 */
export class HttpClient {
  protected readonly $fetch: $Fetch
  protected readonly fetchFn: typeof fetch
  protected readonly timeoutMs: number
  protected readonly defaultHeaders: Record<string, string>
  protected readonly maxRetries: number
  protected readonly retryDelayMs: number
  private readonly rateLimiters: Map<string, RateLimiter> = new Map()

  constructor(options: HttpClientOptions = {}) {
    this.fetchFn = asFreeFetch(options.fetch ?? globalThis.fetch)
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.defaultHeaders = options.headers ?? {}
    this.maxRetries = options.retry ?? 2
    this.retryDelayMs = options.retryDelayMs ?? 1000

    // Create a preconfigured ofetch instance with our defaults.
    // ignoreResponseError: true → don't throw on 4xx/5xx; we map errors ourselves.
    this.$fetch = ofetch.create({
        timeout: this.timeoutMs > 0 ? this.timeoutMs : undefined,
        headers: this.defaultHeaders,
        ignoreResponseError: true
      },
      { fetch: this.fetchFn }
    )
  }

  /**
   * Register a {@link RateLimiter} for a domain (hostname, e.g. "api.mangadex.org").
   * The limiter is called before every `get()` to that domain.
   */
  setRateLimit(domain: string, limiter: RateLimiter): void {
    this.rateLimiters.set(domain, limiter)
  }

  /**
   * Compute exponential-backoff delay with jitter.
   *
   * `delay = baseDelay * 2^attempt + random(0, 250)` capped at 30 seconds.
   */
  private getBackoffDelay(attempt: number): number {
    const delay = this.retryDelayMs * Math.pow(2, attempt) + Math.random() * 250
    return Math.min(delay, 30_000)
  }

  /**
   * Issue a GET request via ofetch. Returns the ofetch raw response which
   * includes `.status`, `.statusText`, `.headers`, `._data` (pre-parsed body).
   *
   * Retries on 429 (respects Retry-After), 5xx (500/502/503/504), and network
   * errors with exponential backoff + jitter. Per-domain rate limiter is
   * honoured if one has been registered via {@link setRateLimit}.
   *
   * Use this when you need to inspect status codes before deciding how to
   * handle the response. The body is available as `response._data`.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / timeout after all retries exhausted.
   */
  async get(
    url: string,
    options: {
      headers?: Record<string, string>
      responseType?: 'text' | 'json' | 'blob' | 'arrayBuffer' | 'stream'
    } = {}
  ): Promise<OfetchResponse<any>> {
    // Resolve domain for rate limiting (best-effort — skip on malformed URLs).
    let hostname: string | undefined
    try { hostname = new URL(url).hostname } catch { /* skip */ }

    let lastError: unknown
    const totalAttempts = this.maxRetries + 1

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      // Rate limiting — acquire permit before dispatching.
      if (hostname) {
        const limiter = this.rateLimiters.get(hostname)
        if (limiter) await limiter.acquire()
      }

      try {
        const response = await this.$fetch.raw(url, {
          method: 'GET',
          headers: options.headers,
          responseType: options.responseType ?? 'text'
        })

        // Retry on 429 with Retry-After (capped at 10s) or exponential backoff.
        if (attempt < this.maxRetries && response.status === 429) {
          const retryAfter = response.headers.get('retry-after')
          let retryMs = 0
          if (retryAfter) {
            const asInt = Number.parseInt(retryAfter, 10)
            if (Number.isFinite(asInt) && asInt > 0 && /^\s*\d+\s*$/.test(retryAfter)) {
              retryMs = asInt * 1000
            } else {
              const asDate = Date.parse(retryAfter)
              if (Number.isFinite(asDate)) {
                retryMs = Math.max(0, asDate - Date.now())
              }
            }
          }
          const delay = retryMs > 0
            ? Math.min(retryMs, 10_000)
            : this.getBackoffDelay(attempt)
          await sleep(delay)
          continue
        }

        // Retry on 5xx server errors.
        if (attempt < this.maxRetries
            && (response.status === 500 || response.status === 502
                || response.status === 503 || response.status === 504)) {
          await sleep(this.getBackoffDelay(attempt))
          continue
        }

        return response
      } catch (err) {
        lastError = err
        // Retry on network errors if we have attempts left.
        if (attempt < this.maxRetries) {
          await sleep(this.getBackoffDelay(attempt))
          continue
        }
      }
    }

    const isTimeout = lastError instanceof DOMException
      && (lastError.name === 'TimeoutError' || lastError.name === 'AbortError')
    throw new SourceError(
      `Network error fetching ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
      isTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR',
      lastError
    )
  }

  /**
   * Issue a GET request returning a **native** `Response`.
   *
   * Use this when you need to call `.text()` / `.json()` / `.arrayBuffer()`
   * on the raw response body yourself (e.g. MangaHere's chapterfun.ashx AJAX
   * loop). Timeout is applied via `AbortSignal.timeout`.
   *
   * @throws {SourceError} 'TIMEOUT' or 'UPSTREAM_ERROR' on network failure / timeout.
   */
  async request(
    url: string,
    options: { headers?: Record<string, string> } = {}
  ): Promise<Response> {
    let hostname: string | null = null
    try {
      hostname = new URL(url).hostname
    } catch {
      hostname = null
    }
    let lastError: unknown
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (hostname) {
        const limiter = this.rateLimiters.get(hostname)
        if (limiter) await limiter.acquire()
      }
      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: { ...this.defaultHeaders, ...options.headers },
          signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined
        })
        const isRetryableStatus = response.status === 429
          || response.status === 500
          || response.status === 502
          || response.status === 503
          || response.status === 504
        if (attempt < this.maxRetries && isRetryableStatus) {
          await response.body?.cancel().catch(() => {})
          await sleep(this.getBackoffDelay(attempt))
          continue
        }
        return response
      } catch (err) {
        lastError = err
        if (attempt < this.maxRetries) {
          await sleep(this.getBackoffDelay(attempt))
          continue
        }
      }
    }
    const isTimeout = lastError instanceof DOMException
      && (lastError.name === 'TimeoutError' || lastError.name === 'AbortError')
    throw new SourceError(
      `Network error fetching ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
      isTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR',
      lastError
    )
  }
}

/** Default cap for source page image downloads (matches dashboard decode budget). */
export const DEFAULT_FETCH_ASSET_MAX_BYTES = 20 * 1024 * 1024

/**
 * Read a response body up to `maxBytes`, rejecting oversized payloads before
 * materializing the full buffer in memory.
 */
export async function readArrayBufferWithLimit(
  response: Response,
  maxBytes: number
): Promise<ArrayBuffer> {
  const contentLength = response.headers.get('content-length')
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10)
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => {})
      throw new SourceError(
        `Response exceeds maximum size of ${maxBytes} bytes (content-length ${declared})`,
        'UPSTREAM_ERROR'
      )
    }
  }

  if (!response.body) {
    return new ArrayBuffer(0)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new SourceError(
          `Response exceeds maximum size of ${maxBytes} bytes`,
          'UPSTREAM_ERROR'
        )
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
  return out.buffer
}

// ─── Standard error mapping helpers ───────────────────────────────────────

/** Context label prepended to error messages, e.g. "MangaDex", "ComicK". */
export type SourceLabel = string

/**
 * Assert that an HTTP status code is OK. Maps 429 → RATE_LIMITED,
 * 404 → NOT_FOUND, other non-2xx → UPSTREAM_ERROR.
 *
 * Works with both native `Response.status` and ofetch `FetchResponse.status`.
 *
 * @throws {SourceError} with the appropriate code.
 */
export function assertStatus(status: number, label: SourceLabel, url?: string): void {
  if (status >= 200 && status < 300) return
  if (status === 429) {
    throw new SourceError(`${label} rate limited (429)${url ? `: ${url}` : ''}`, 'RATE_LIMITED')
  }
  if (status === 404) {
    throw new SourceError(`${label} not found (404)${url ? `: ${url}` : ''}`, 'NOT_FOUND')
  }
  throw new SourceError(
    `${label} HTTP ${status}${url ? `: ${url}` : ''}`,
    'UPSTREAM_ERROR'
  )
}

/**
 * Assert that a Response is OK. Maps 429 → RATE_LIMITED, 404 → NOT_FOUND,
 * other non-2xx → UPSTREAM_ERROR.
 *
 * @throws {SourceError} with the appropriate code.
 */
export function assertOk(response: Response, label: SourceLabel, url?: string): void {
  assertStatus(response.status, label, url)
}

/**
 * GET a URL via `client` and return the response body as text.
 * Uses ofetch for automatic timeout and response parsing.
 * Applies standard error mapping via {@link assertStatus}.
 */
export async function fetchText(
  client: HttpClient,
  url: string,
  options: { headers?: Record<string, string>; label?: SourceLabel } = {}
): Promise<string> {
  const label = options.label ?? 'Source'
  const response = await client.get(url, {
    headers: options.headers,
    responseType: 'text'
  })
  assertStatus(response.status, label, url)
  return response._data as string
}

/**
 * GET a URL via `client` and parse the response as JSON.
 * Uses ofetch for automatic timeout and JSON parsing.
 * Applies standard error mapping + parse error → SourceError('PARSE_ERROR').
 */
export async function fetchJson<T>(
  client: HttpClient,
  url: string,
  options: { headers?: Record<string, string>; label?: SourceLabel } = {}
): Promise<T> {
  const label = options.label ?? 'Source'
  const response = await client.get(url, {
    headers: options.headers,
    responseType: 'text'
  })
  assertStatus(response.status, label, url)
  const raw = response._data
  if (typeof raw !== 'string') {
    return raw as T
  }
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    throw new SourceError(`${label} returned non-JSON body: ${url}`, 'PARSE_ERROR', err)
  }
}

// ─── User-Agent constants ────────────────────────────────────────────────

/** Standard skald-scan User-Agent (non-browser, for API-style providers). */
export const SKALD_USER_AGENT = 'skald-scan/sources (+https://github.com/skald-scan)'

/**
 * Browser-like User-Agent string. Used by providers that scrape HTML sites
 * which 403 bare/default fetch clients (AsuraScans, WeebCentral, MangaKakalot).
 */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'

/** Pool of realistic browser User-Agent strings for rotation. */
export const BROWSER_USER_AGENTS: readonly string[] = [
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
]

/**
 * Pick a random User-Agent string from the rotation pool.
 * Equivalent to `BROWSER_USER_AGENTS[Math.floor(Math.random() * BROWSER_USER_AGENTS.length)]`.
 */
export function pickRandomUserAgent(): string {
  return BROWSER_USER_AGENTS[Math.floor(Math.random() * BROWSER_USER_AGENTS.length)] ?? ''
}

/** Browser-like accept headers for HTML scraping. */
export const BROWSER_ACCEPT_HEADERS: Record<string, string> = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
}

/** Browser-like Sec-Fetch headers, used by WeebCentral / MangaKakalot. */
export const SEC_FETCH_HEADERS: Record<string, string> = {
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin'
}

// ─── Browser-headers helper ──────────────────────────────────────────────

/**
 * Build a set of browser-mimicking HTTP headers, matching a modern Chrome
 * request. Rotates User-Agent from the pool unless one is provided.
 *
 * @param options.userAgent       Override the User-Agent (falls back to pool rotation).
 * @param options.referer         Optional Referer header.
 * @param options.isJson          Use JSON-flavoured Accept and X-Requested-With.
 * @param options.acceptLanguage  Override Accept-Language (defaults to en-US,en;q=0.9).
 */
export function buildBrowserHeaders(options?: {
  userAgent?: string
  referer?: string
  isJson?: boolean
  acceptLanguage?: string
}): Record<string, string> {
  const ua = options?.userAgent ?? pickRandomUserAgent()
  const isJson = options?.isJson ?? false

  const headers: Record<string, string> = {
    'User-Agent': ua,
    Accept: isJson
      ? 'application/json, text/plain, */*'
      : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': options?.acceptLanguage ?? 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    Connection: 'keep-alive',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-Mode': isJson ? 'cors' : 'navigate',
    'Sec-Fetch-Dest': isJson ? 'empty' : 'document',
    'Cache-Control': 'no-cache'
  }

  if (!isJson) {
    headers['Upgrade-Insecure-Requests'] = '1'
    headers['Sec-Fetch-User'] = '?1'
  }

  if (isJson) {
    headers['X-Requested-With'] = 'XMLHttpRequest'
  }

  if (options?.referer) {
    headers.Referer = options.referer
  }

  return headers
}
