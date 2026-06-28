// Comix source adapter.
//
// Comix (https://comix.to) is a Next.js app that embeds data via React Server
// Components (RSC) streaming payloads inside `<script>` tags. Manga detail and
// chapter reader pages are parsed by extracting these `self.__next_f.push(...)`
// payloads. Search and chapter lists use a public JSON API under `/api/v2`.
//
// All HTTP goes through the global `fetch` (constructor-injectable for tests).

import { MangaStatus } from '../../constants'
import type { MangaSource } from '../../interface'
import type {
  SourceChapter,
  SourceChapterOptions,
  SourceChapterPage,
  SourceManga,
  SourceMangaTranslations,
  SourceSearchOptions,
  SourceSearchResult,
} from '../../types'
import { SourceError } from '../../types'

/** Comix base URL. */
const COMIX_BASE_URL = 'https://comix.to'

/** Default request timeout (ms). */
const DEFAULT_TIMEOUT_MS = 15_000

/** Cap chapter pagination to bound runaway loops on misbehaving upstreams. */
const MAX_CHAPTER_PAGES = 50

/** Options accepted by the Comix source constructor. */
export interface ComixSourceOptions {
  /** Override the base URL (default `https://comix.to`). Used by self-hosters / tests. */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

// ─── Upstream JSON / RSC shapes ─────────────────────────────────────────────
// We only declare fields the adapter reads. Comix returns many more; keeping
// the surface narrow limits the blast radius of upstream drift.

interface ComixGenre {
  title: string
}

interface ComixNamed {
  title: string
}

interface ComixPoster {
  large?: string | null
}

interface ComixManga {
  hid: string
  slug: string
  title: string
  synopsis?: string | null
  status?: string
  rated_avg?: number
  follows_total?: number
  poster?: ComixPoster
  genre?: ComixGenre[]
  author?: ComixNamed[]
  artist?: ComixNamed[]
  alt_titles?: string[]
}

interface ComixSearchItem {
  slug: string
  title: string
  synopsis?: string | null
  status?: string
  rated_avg?: number
  follows_total?: number
  poster?: ComixPoster
}

interface ComixPagination {
  current_page: number
  last_page: number
}

interface ComixSearchResponse {
  result?: {
    items?: ComixSearchItem[]
    pagination?: ComixPagination
  }
}

interface ComixChapterItem {
  chapter_id: number
  name?: string | null
  number: string
  created_at?: number | null
  is_official?: number
  scanlation_group?: { name: string } | null
  lang?: string
}

interface ComixChapterListResponse {
  result?: {
    items?: ComixChapterItem[]
    pagination?: ComixPagination
  }
}

interface ComixChapterImage {
  url: string
}


/**
 * Map Comix's textual status to the local MangaStatus enum.
 *
 * @param status - Raw status string from Comix.
 * @returns The normalised status, defaulting to `Completed` when unknown.
 */
function mapComixStatus(status: string | undefined | null): MangaStatus {
  switch (status?.trim().toLowerCase()) {
    case 'releasing': return MangaStatus.Ongoing
    case 'completed': return MangaStatus.Completed
    case 'hiatus': return MangaStatus.Hiatus
    case 'cancelled': return MangaStatus.Cancelled
    default:
      return MangaStatus.Completed
  }
}

/**
 * Build the per-language translations map.
 *
 * Comix is effectively English-first, so canonical data lives under `en`.
 *
 * @param manga - Raw Comix manga object.
 * @returns A `SourceMangaTranslations` object.
 */
function buildTranslations(manga: ComixManga): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (manga.title) titles.en = manga.title

  const descriptions: Record<string, string> = {}
  if (manga.synopsis) descriptions.en = manga.synopsis

  const altTitles: Record<string, string[]> = {}
  const alt = (manga.alt_titles ?? []).filter(Boolean)
  if (alt.length > 0) altTitles.en = alt

  const tags: Record<string, string[]> = {}
  const genreNames = (manga.genre ?? []).map(g => g.title).filter(Boolean)
  if (genreNames.length > 0) tags.en = genreNames

  return { titles, descriptions, altTitles, tags }
}

/**
 * Comix manga source.
 *
 * Implements the `MangaSource` contract against Comix's JSON API and Next.js RSC
 * payloads. Search, manga detail, chapter listing, and chapter pages are all
 * supported, making this a `FULL` priority source.
 *
 * @example
 * ```ts
 * const comix = new ComixSource()
 * const { data } = await comix.searchManga('solo leveling')
 * const manga = await comix.getManga(data[0].id)
 * const chapters = await comix.getMangaChapters(manga.id)
 * const pages = await comix.getChapterPages(chapters.data[0].id)
 * ```
 */
export class ComixSource implements MangaSource {
  readonly id = 'comix'
  readonly name = 'Comix'

  private readonly baseUrl: string
  private readonly fetchFn: typeof fetch
  private readonly timeoutMs: number

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: ComixSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? COMIX_BASE_URL
    this.fetchFn = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  /**
   * Search Comix's manga catalogue.
   *
   * Calls `/api/v2/manga?keyword=<query>&page=<page>&limit=28&order[relevance]=desc&genres_mode=or`
   * and maps the returned items into the source-agnostic search shape.
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset }`. Comix's page size is fixed at 28;
   *   this adapter maps `offset` onto page numbers.
   * @returns Promise of `{ data: SourceSearchResult[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the response shape is unexpected.
   *
   * @example
   * ```ts
   * const { data } = await comix.searchManga('chainsaw man', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const pageSize = 28
    const offset = Math.max(0, options.offset ?? 0)
    const page = Math.floor(offset / pageSize) + 1

    const params = new URLSearchParams({
      'order[relevance]': 'desc',
      keyword: query,
      genres_mode: 'or',
      limit: String(pageSize),
      page: String(page),
    })

    const payload = await this.getJson<ComixSearchResponse>(`${this.baseUrl}/api/v2/manga?${params.toString()}`)
    const items = payload.result?.items ?? []

    const data = items.map((item): SourceSearchResult => ({
      id: item.slug,
      title: item.title,
      description: item.synopsis ?? null,
      coverUrl: item.poster?.large ?? null,
      status: item.status ? mapComixStatus(item.status) : null,
      tags: [],
    }))

    const pagination = payload.result?.pagination
    const hasNextPage = pagination != null && pagination.current_page < pagination.last_page
    return { data, total: offset + data.length + (hasNextPage ? 1 : 0) }
  }

  /**
   * Fetch full metadata for one manga by its Comix slug.
   *
   * Loads `/title/<mangaId>` and extracts the manga object from the embedded RSC
   * payloads. The RSC format is a sequence of `self.__next_f.push([1,"..."])`
   * calls whose quoted payload decodes to a JSON object prefixed with `d:`.
   *
   * @param mangaId - Comix manga slug (e.g. `rm2xv-solo-leveling`).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if no manga payload is found,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the RSC
   *   payloads cannot be decoded.
   *
   * @example
   * ```ts
   * const manga = await comix.getManga('rm2xv-solo-leveling')
   * console.log(manga.title, manga.status)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const html = await this.getText(`${this.baseUrl}/title/${encodeURIComponent(mangaId)}`)
    const manga = extractMangaFromRsc(html)
    if (!manga) {
      throw new SourceError(`Comix: no manga data found for ${mangaId}`, 'NOT_FOUND')
    }

    const authorNames = (manga.author ?? []).map(a => a.title).filter(Boolean)
    const artistNames = (manga.artist ?? []).map(a => a.title).filter(Boolean)

    return {
      id: manga.slug || mangaId,
      title: manga.title || mangaId,
      description: manga.synopsis ?? null,
      status: mapComixStatus(manga.status),
      tags: (manga.genre ?? []).map(g => g.title).filter(Boolean),
      author: authorNames[0] ?? null,
      artist: artistNames[0] ?? null,
      coverUrl: manga.poster?.large ?? null,
      translations: buildTranslations(manga),
    }
  }

  /**
   * List chapters for a Comix manga.
   *
   * The chapter API requires Comix's internal `hid` (the first segment of the slug).
   * This adapter derives `hid` from the incoming `mangaId` slug, then pages through
   * `/api/v2/manga/<hid>/chapters?order[number]=desc&limit=100`.
   *
   * @param mangaId - Comix manga slug.
   * @param options - Optional `{ language, includeUnavailable }`. `language` filters
   *   by the chapter's `lang` field when present.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'NOT_FOUND' if the hid cannot be derived,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the response
   *   shape is unexpected.
   *
   * @example
   * ```ts
   * const { data } = await comix.getMangaChapters('rm2xv-solo-leveling')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const hid = extractHidFromSlug(mangaId)
    if (!hid) {
      throw new SourceError(`Comix: cannot derive hid from slug ${mangaId}`, 'NOT_FOUND')
    }

    const requestedLangs = normalizeLanguages(options.language)
    const limit = 100
    const collected: SourceChapter[] = []
    let page = 1

    while (page <= MAX_CHAPTER_PAGES) {
      const params = new URLSearchParams({
        limit: String(limit),
        page: String(page),
        'order[number]': 'desc',
      })
      const payload = await this.getJson<ComixChapterListResponse>(
        `${this.baseUrl}/api/v2/manga/${hid}/chapters?${params.toString()}`,
      )

      const items = payload.result?.items ?? []
      if (items.length === 0) break

      for (const item of items) {
        const chapterNumber = Number.parseFloat(item.number)
        if (!Number.isFinite(chapterNumber)) continue

        const language = item.lang?.toLowerCase() || 'en'
        if (requestedLangs.size > 0 && !requestedLangs.has(language)) continue

        collected.push({
          id: `${mangaId}/${item.chapter_id}-chapter-${item.number}`,
          title: item.name ?? null,
          chapterNumber,
          language,
          pagesCount: 0,
          isUnavailable: false,
          scanlatorId: item.scanlation_group?.name ?? null,
          volume: null,
          externalUrl: null,
        })
      }

      const pagination = payload.result?.pagination
      if (!pagination || pagination.current_page >= pagination.last_page) break
      page += 1
    }

    return { data: collected, total: collected.length }
  }

  /**
   * Fetch the ordered image URLs for a single Comix chapter.
   *
   * Loads `/title/<chapterId>` and extracts `chapter.images` from the embedded RSC
   * payloads. The expected `chapterId` format is `<mangaSlug>/<chapterNumericId>-chapter-<number>`.
   *
   * @param chapterId - Composite Comix chapter id from `SourceChapter.id`.
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if the chapter has no images,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the RSC
   *   payloads cannot be decoded.
   *
   * @example
   * ```ts
   * const pages = await comix.getChapterPages(chapters.data[0].id)
   * console.log(pages[0].url)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const html = await this.getText(`${this.baseUrl}/title/${chapterId}`)
    const images = extractChapterImagesFromRsc(html)
    if (!images || images.length === 0) {
      throw new SourceError(`Comix: no images found for chapter ${chapterId}`, 'NOT_FOUND')
    }

    return images.map((img): SourceChapterPage => ({
      url: img.url,
    }))
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * GET a URL and parse the response as JSON.
   *
   * @param url - URL to fetch.
   * @returns Parsed JSON body.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on non-JSON body.
   */
  private async getJson<T>(url: string): Promise<T> {
    const response = await this.rawGet(url)
    let payload: T
    try {
      payload = (await response.json()) as T
    } catch (err) {
      throw new SourceError(`Comix: non-JSON response from ${url}`, 'PARSE_ERROR', err)
    }
    return payload
  }

  /**
   * GET a URL and return the response body as text.
   *
   * @param url - URL to fetch.
   * @returns Response body text.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429.
   */
  private async getText(url: string): Promise<string> {
    const response = await this.rawGet(url)
    return response.text()
  }

  /**
   * Issue a GET request with the adapter's standard headers + timeout.
   *
   * @param url - URL to fetch.
   * @returns Raw `Response` object.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429.
   */
  private async rawGet(url: string): Promise<Response> {
    let response: Response
    try {
      response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json, text/html, */*',
          'User-Agent': 'skald-scan/sources (+https://github.com/skald-scan)',
          Referer: this.baseUrl,
        },
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `Comix network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError(`Comix rate limited (429): ${url}`, 'RATE_LIMITED')
    }
    if (!response.ok) {
      if (response.status === 404) {
        throw new SourceError(`Comix not found: ${url}`, 'NOT_FOUND')
      }
      throw new SourceError(
        `Comix HTTP ${response.status} ${response.statusText}: ${url}`,
        'UPSTREAM_ERROR',
      )
    }
    return response
  }
}

/**
 * Extract the Comix `hid` from a manga slug.
 *
 * Comix slugs are `{hid}-{kebab-title}`; the hid is the segment before the first
 * hyphen. If the input already looks like an hid (no hyphen), it is returned as-is.
 *
 * @param slug - Comix manga slug.
 * @returns The hid, or `undefined` if the slug is empty.
 */
function extractHidFromSlug(slug: string): string | undefined {
  if (!slug) return undefined
  const firstHyphen = slug.indexOf('-')
  return firstHyphen === -1 ? slug : slug.slice(0, firstHyphen)
}

/**
 * Normalise the `SourceChapterOptions.language` field into a Set of lowercase
 * language codes. Accepts a single string, an array of strings, or undefined.
 *
 * @param language - The language option.
 * @returns Set of lowercase language codes (empty when input is absent).
 */
function normalizeLanguages(language: string | string[] | undefined): Set<string> {
  if (!language) return new Set()
  const arr = Array.isArray(language) ? language : [language]
  return new Set(arr.map(l => l.toLowerCase()))
}

/**
 * Parse all RSC payloads embedded in a Comix HTML page.
 *
 * Next.js RSC streaming pushes arrays like `self.__next_f.push([1,"<escaped>"])`.
 * The escaped string is JSON-unescaped, then stripped of the leading `d:` prefix
 * and parsed as JSON.
 *
 * @param html - Raw HTML page.
 * @returns Flattened array of decoded payload objects.
 */
function parseRscPayloads(html: string): unknown[] {
  const re = /self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g
  const results: unknown[] = []
  let match: RegExpExecArray | null

  while ((match = re.exec(html)) !== null) {
    try {
      const escaped = match[1]
      const unescaped = JSON.parse(`"${escaped}"`) as string
      if (unescaped.startsWith('d:')) {
        const json = unescaped.slice(2)
        const parsed = JSON.parse(json)
        if (Array.isArray(parsed)) {
          for (const item of parsed) results.push(item)
        } else {
          results.push(parsed)
        }
      }
    } catch {
      // Skip malformed payloads; the page usually contains many redundant ones.
    }
  }

  return results
}

/**
 * Extract the manga metadata object from the RSC payloads on a title page.
 *
 * @param html - Raw HTML of `/title/<slug>`.
 * @returns The `ComixManga` object, or `undefined` if not found.
 */
function extractMangaFromRsc(html: string): ComixManga | undefined {
  for (const item of parseRscPayloads(html)) {
    if (isRecord(item) && isComixManga(item.manga)) {
      return item.manga
    }
  }
  return undefined
}

/**
 * Extract the chapter images from the RSC payloads on a chapter page.
 *
 * @param html - Raw HTML of `/title/<chapterId>`.
 * @returns Array of image objects, or `undefined` if not found.
 */
function extractChapterImagesFromRsc(html: string): ComixChapterImage[] | undefined {
  for (const item of parseRscPayloads(html)) {
    if (isRecord(item) && isRecord(item.chapter) && Array.isArray(item.chapter.images)) {
      const images = item.chapter.images.filter((img): img is ComixChapterImage =>
        isRecord(img) && typeof img.url === 'string',
      )
      if (images.length > 0) return images
    }
  }
  return undefined
}

/**
 * Narrow an `unknown` value to a plain object record.
 *
 * @param value - Value to test.
 * @returns `true` if `value` is a non-null object (excluding arrays).
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Type-guard a decoded RSC manga payload.
 *
 * @param value - Value to test.
 * @returns `true` if `value` matches the fields this adapter reads.
 */
function isComixManga(value: unknown): value is ComixManga {
  return isRecord(value)
    && typeof value.hid === 'string'
    && typeof value.slug === 'string'
    && typeof value.title === 'string'
}
