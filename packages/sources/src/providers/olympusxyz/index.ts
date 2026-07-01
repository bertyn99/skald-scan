// OlympusXYZ (olympusxyz.com) source adapter.
//
// OlympusXYZ is a Nuxt 3 SSR site with a Laravel backend. Spanish-language
// manga/manhwa scanlation. The catalogue is exposed via `/api/series` (JSON),
// while series/chapter detail pages are server-rendered with Nuxt and embed a
// `#__NUXT_DATA__` JSON blob carrying the data we need.
//
// All HTTP goes through the shared `HttpClient` (constructor-injectable for tests).

import { load } from '../../html'
import { assertOk, HttpClient, SKALD_USER_AGENT } from '../../http'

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
import { finalizeSearchResults } from '../../utils/search'

/** OlympusXYZ base URL. */
const OLYMPUS_BASE_URL = 'https://olympusxyz.com'

/** Max catalogue pages scanned per `searchManga` call (15 items each). */
const SEARCH_MAX_PAGES = 3

/** Separator used to pack `{numericChapterId}` + `{mangaId}` into `SourceChapter.id`. */
const CHAPTER_ID_SEPARATOR = '_'

/** Options accepted by the OlympusXYZ source constructor. */
export interface OlympusXYZSourceOptions {
  /** Override the base URL (default `https://olympusxyz.com`). */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

// ─── Nuxt payload shapes (subset we read) ──────────────────────────────────

interface OlympusStatus {
  id?: number
  name?: string
}

interface OlympusGenre {
  id?: number
  name?: string
}

interface OlympusSeries {
  name?: string
  summary?: string
  slug?: string
  status?: OlympusStatus
  genres?: OlympusGenre[]
  cover?: string
  type?: string
}

interface OlympusChapter {
  id?: number | string
  name?: string
  published_at?: string
}

interface OlympusSeriesListItem {
  id?: number
  name?: string
  slug?: string
  status?: OlympusStatus
  type?: string
  cover?: string
  chapter_count?: number
}

interface OlympusSeriesListPage {
  data?: OlympusSeriesListItem[]
  total?: number
  per_page?: number
  current_page?: number
}

interface OlympusSeriesListResponse {
  /** Legacy flat list (tests / older API). */
  data?: OlympusSeriesListItem[] | {
    series?: OlympusSeriesListPage
    recommended_series?: unknown
  }
  total?: number
  per_page?: number
  current_page?: number
}

function parseSeriesListPage(body: OlympusSeriesListResponse): OlympusSeriesListPage {
  const root = body.data
  if (root && !Array.isArray(root) && Array.isArray(root.series?.data)) {
    return root.series
  }
  const items = Array.isArray(root) ? root : []
  return {
    data: items,
    total: body.total ?? items.length,
    per_page: body.per_page ?? 15,
    current_page: body.current_page ?? 1
  }
}

// ─── Type guards & walkers ─────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asStatus(value: unknown): OlympusStatus | null {
  return isRecord(value) ? (value as OlympusStatus) : null
}

function asGenre(value: unknown): OlympusGenre | null {
  return isRecord(value) ? (value as OlympusGenre) : null
}

/**
 * Recursively walk `data` (depth-first) and return the first value that
 * satisfies `predicate`. The Nuxt `__NUXT_DATA__` payload is opaque, so we
 * locate the series / chapters / pages by shape rather than by position.
 */
function deepFind<T>(
  data: unknown,
  predicate: (value: unknown) => value is T,
): T | undefined {
  if (predicate(data)) return data
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = deepFind(item, predicate)
      if (found !== undefined) return found
    }
  } else if (isRecord(data)) {
    for (const value of Object.values(data)) {
      const found = deepFind(value, predicate)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** Matches the series payload on a `/series/<id>` page. */
function isSeriesObject(value: unknown): value is OlympusSeries {
  if (!isRecord(value)) return false
  return typeof value.name === 'string'
    && typeof value.slug === 'string'
    && ('summary' in value || 'cover' in value || 'genres' in value)
}

/** Matches the chapter rows inside `__NUXT_DATA__` (id + name, may carry date). */
function isChapterArray(value: unknown): value is OlympusChapter[] {
  if (!Array.isArray(value) || value.length === 0) return false
  return value.every(item =>
    isRecord(item)
    && (typeof item.id === 'number' || typeof item.id === 'string')
    && typeof item.name === 'string',
  )
}

/** Matches the pages array (flat list of absolute http(s) image URLs). */
function isPagesArray(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length === 0) return false
  return value.every(item => typeof item === 'string' && /^https?:\/\//i.test(item))
}

// ─── Mapping helpers ───────────────────────────────────────────────────────

/**
 * Map an OlympusXYZ status string to the local enum.
 *
 * OlympusXYZ prints Spanish status text like `Activo` / `Finalizado` /
 * `Pausado` / `Cancelado` / `Abandonado`. We default to Ongoing for anything
 * we don't recognise.
 */
function mapOlympusStatus(raw: string | null | undefined): MangaStatus {
  if (!raw) return MangaStatus.Ongoing
  const s = raw.trim().toLowerCase()
  if (s.startsWith('activo')) return MangaStatus.Ongoing
  if (s.startsWith('finali')) return MangaStatus.Completed
  if (s.startsWith('paus')) return MangaStatus.Hiatus
  if (s.startsWith('cancel')) return MangaStatus.Cancelled
  if (s.startsWith('abandon')) return MangaStatus.Cancelled
  return MangaStatus.Ongoing
}

/** Build the per-language translations map. OlympusXYZ is Spanish-only. */
function buildTranslations(
  title: string,
  description: string | null,
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (title) titles.es = title

  const descriptions: Record<string, string> = {}
  if (description) descriptions.es = description

  const tagsMap: Record<string, string[]> = {}
  if (tags.length > 0) tagsMap.es = tags

  return { titles, descriptions, altTitles: {}, tags: tagsMap }
}

/**
 * Extract and parse the Nuxt 3 SSR payload (`#__NUXT_DATA__`) from an HTML
 * document. Returns the raw JSON value (usually a flat array of references,
 * but for OlympusXYZ the series/chapter payloads are inlined).
 *
 * @throws {SourceError} code 'PARSE_ERROR' if the script tag is missing or the
 *   body cannot be `JSON.parse`d.
 */
function parseNuxtData(html: string): unknown {
  const $ = load(html)
  const raw = $.find('#__NUXT_DATA__').first().text()
  if (!raw) {
    throw new SourceError(
      'OlympusXYZ: __NUXT_DATA__ not found',
      'PARSE_ERROR',
    )
  }
  try {
    return JSON.parse(raw)
  } catch (err) {
    throw new SourceError(
      'OlympusXYZ: failed to parse __NUXT_DATA__',
      'PARSE_ERROR',
      err,
    )
  }
}

/**
 * Normalise the `SourceChapterOptions.language` field into a Set of lowercase
 * language codes. Accepts a single string, an array of strings, or undefined.
 */
function normalizeLanguages(language: string | string[] | undefined): Set<string> {
  if (!language) return new Set()
  const arr = Array.isArray(language) ? language : [language]
  return new Set(arr.map(l => l.toLowerCase()))
}

// ─── Source ────────────────────────────────────────────────────────────────

/**
 * OlympusXYZ manga source.
 *
 * Scrapes `olympusxyz.com` for search, manga detail, chapter listings, and
 * chapter pages. The catalogue is exposed as JSON at `/api/series`; series
 * detail is a Nuxt 3 SSR page that embeds a `__NUXT_DATA__` blob with all
 * metadata and chapter rows; chapter pages live in the same blob on
 * `/capitulo/<id>/<slug>`. All four `MangaSource` methods are implemented,
 * making this a `FULL` priority source.
 *
 * OlympusXYZ does not surface author / artist metadata, so those fields are
 * reported as `null`. The site is Spanish-only, so every translation entry is
 * keyed under `es`.
 *
 * @example
 * ```ts
 * const olymp = new OlympusXYZSource()
 * const { data } = await olymp.searchManga('resurreccion')
 * const manga = await olymp.getManga(data[0].id)
 * const chapters = await olymp.getMangaChapters(manga.id)
 * const pages = await olymp.getChapterPages(chapters.data[0].id)
 * ```
 */
export class OlympusXYZSource implements MangaSource {
  readonly id = 'olympusxyz'
  readonly name = 'OlympusXYZ'

  private readonly baseUrl: string
  private readonly client: HttpClient

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: OlympusXYZSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? OLYMPUS_BASE_URL
    this.client = new HttpClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'User-Agent': SKALD_USER_AGENT,
        Referer: this.baseUrl,
      },
    })
  }

  /**
   * Search OlympusXYZ's catalogue.
   *
   * The `/api/series` endpoint does NOT support name filtering server-side,
   * so this method fetches the first {@link SEARCH_MAX_PAGES} catalogue pages
   * (15 items each) and filters client-side by
   * `name.toLowerCase().includes(query.toLowerCase())`. `options.limit` and
   * `options.offset` are applied client-side by slicing the filtered list.
   *
   * @param query - Title fragment to match (case-insensitive).
   * @param options - Optional `{ limit, offset }`. `contentRating` is ignored
   *   (OlympusXYZ does not expose a content-rating filter).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is
   *   the number of filtered matches across the scanned pages (pre-slice).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on non-JSON body.
   *
   * @example
   * ```ts
   * const { data } = await olymp.searchManga('resurreccion', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const needle = query.trim().toLowerCase()
    const matches: SourceSearchResult[] = []
    const hardCap = Math.max(options.limit ?? 0, 50)

    for (let page = 1; page <= SEARCH_MAX_PAGES; page++) {
      const url = `${this.baseUrl}/api/series?type=comic&direction=asc&page=${page}`
      const body = await this.fetchJson<OlympusSeriesListResponse>(url)
      const listPage = parseSeriesListPage(body)
      const items = listPage.data ?? []
      if (items.length === 0) break

      for (const item of items) {
        const name = typeof item.name === 'string' ? item.name : ''
        if (!name) continue
        if (needle && !name.toLowerCase().includes(needle)) continue

        const slug = typeof item.slug === 'string' ? item.slug : ''
        const id = slug
          ? `comic-${slug}`
          : (typeof item.id !== 'undefined' ? String(item.id) : '')
        if (!id) continue

        const statusName = asStatus(item.status)?.name
        matches.push({
          id,
          title: name,
          description: null,
          coverUrl: typeof item.cover === 'string' ? item.cover : null,
          status: mapOlympusStatus(statusName),
          tags: [],
          chapterCount: item.chapter_count ?? null,
          localeTitles: { es: name }
        })
      }

      if (matches.length >= hardCap) break

      const total = listPage.total ?? 0
      const perPage = listPage.per_page ?? 15
      if (page * perPage >= total) break
    }

    const offset = Math.max(0, options.offset ?? 0)
    const limit = options.limit && options.limit > 0 ? options.limit : matches.length
    const sliced = matches.slice(offset, offset + limit)

    return { data: finalizeSearchResults(sliced, 'es'), total: matches.length }
  }

  /**
   * Fetch one OlympusXYZ series detail.
   *
   * GETs `${baseUrl}/series/<mangaId>` and extracts the embedded
   * `__NUXT_DATA__` payload, then walks it to find the series object (the one
   * that carries `name`, `slug`, `summary`, `cover`, `genres`, …). OlympusXYZ
   * does not surface author / artist on the detail page, so those fields are
   * `null`.
   *
   * @param mangaId - OlympusXYZ manga id (the trailing `comic-<slug>` of the URL).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the Nuxt data has no series
   *   payload (the canonical "this manga doesn't exist" signal),
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' on
   *   unreadable body.
   *
   * @example
   * ```ts
   * const manga = await olymp.getManga('comic-resurreccion-solitaria-...')
   * console.log(manga.title, manga.tags)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const url = `${this.baseUrl}/series/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(url)
    const data = parseNuxtData(html)

    const series = deepFind(data, isSeriesObject)
    if (!series) {
      throw new SourceError(
        `OlympusXYZ: series payload not found in __NUXT_DATA__ for ${mangaId}`,
        'NOT_FOUND',
      )
    }

    const title = typeof series.name === 'string' ? series.name.trim() : ''
    if (!title) {
      throw new SourceError(
        `OlympusXYZ: manga ${mangaId} has no title`,
        'NOT_FOUND',
      )
    }

    const summary = typeof series.summary === 'string'
      ? series.summary.trim()
      : null
    const description = summary && summary.length > 0 ? summary : null

    const statusName = asStatus(series.status)?.name
    const status = mapOlympusStatus(statusName)

    const tags: string[] = []
    if (Array.isArray(series.genres)) {
      for (const g of series.genres) {
        const genre = asGenre(g)
        const name = genre?.name
        if (typeof name === 'string') {
          const trimmed = name.trim()
          if (trimmed) tags.push(trimmed)
        }
      }
    }

    const coverUrl = typeof series.cover === 'string' ? series.cover : null

    return {
      id: mangaId,
      title,
      description,
      status,
      tags,
      author: null,
      artist: null,
      coverUrl,
      translations: buildTranslations(title, description, tags),
    }
  }

  /**
   * List chapters for an OlympusXYZ series.
   *
   * GETs `${baseUrl}/series/<mangaId>` and walks `__NUXT_DATA__` for the
   * chapters array (a flat array of `{ id, name, published_at }` rows).
   * Chapters are sorted by parsed chapter number, latest first. Each
   * `SourceChapter.id` is packed as `${numericId}_${mangaId}` so the chapter
   * page URL can be reconstructed in {@link getChapterPages}.
   *
   * @param mangaId - OlympusXYZ manga id.
   * @param options - Reserved. OlympusXYZ is single-language (Spanish) so the
   *   `language` filter is applied client-side by comparing against `'es'`.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const { data } = await olymp.getMangaChapters('comic-resurreccion-solitaria-...')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const url = `${this.baseUrl}/series/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(url)
    const data = parseNuxtData(html)

    const langs = normalizeLanguages(options.language)
    const filterLangs = langs.size > 0

    const chaptersRaw = deepFind(data, isChapterArray) ?? []
    const chapters: SourceChapter[] = []
    for (const raw of chaptersRaw) {
      const idValue = raw.id
      if (typeof idValue !== 'number' && typeof idValue !== 'string') continue
      const numericId = typeof idValue === 'number'
        ? idValue
        : Number.parseFloat(idValue)
      if (!Number.isFinite(numericId)) continue

      const nameValue = typeof raw.name === 'string' ? raw.name.trim() : ''
      const chapterNumber = Number.parseFloat(nameValue)
      if (!Number.isFinite(chapterNumber)) continue

      const language = 'es'
      if (filterLangs && !langs.has(language)) continue

      chapters.push({
        id: `${numericId}${CHAPTER_ID_SEPARATOR}${mangaId}`,
        title: null,
        chapterNumber,
        language,
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: 'olympus',
        volume: null,
        externalUrl: null,
      })
    }

    chapters.sort((a, b) => b.chapterNumber - a.chapterNumber)

    return { data: chapters, total: chapters.length }
  }

  /**
   * Scrape the ordered image URLs for one OlympusXYZ chapter.
   *
   * GETs `${baseUrl}/capitulo/<numericId>/<mangaId>` and walks
   * `__NUXT_DATA__` for the pages array — a flat array of absolute image URLs
   * served from `media.imagesolymp.xyz`. URLs are returned in DOM order, which
   * is the reading order on OlympusXYZ.
   *
   * @param chapterId - Packed chapter id from `SourceChapter.id`
   *   (`${numericId}_${mangaId}`).
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if no pages array is present,
   *   'PARSE_ERROR' if `chapterId` is malformed, 'UPSTREAM_ERROR' on network
   *   failure / non-2xx.
   *
   * @example
   * ```ts
   * const pages = await olymp.getChapterPages(chapters.data[0].id)
   * console.log(pages.length)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const sepIndex = chapterId.indexOf(CHAPTER_ID_SEPARATOR)
    if (sepIndex <= 0) {
      throw new SourceError(
        `OlympusXYZ: chapter id "${chapterId}" is missing the manga suffix`,
        'PARSE_ERROR',
      )
    }
    const numericId = chapterId.slice(0, sepIndex)
    const mangaId = chapterId.slice(sepIndex + CHAPTER_ID_SEPARATOR.length)
    if (!numericId || !mangaId) {
      throw new SourceError(
        `OlympusXYZ: chapter id "${chapterId}" is malformed`,
        'PARSE_ERROR',
      )
    }

    const url = `${this.baseUrl}/capitulo/${encodeURIComponent(numericId)}/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(url)
    const data = parseNuxtData(html)

    const pages = deepFind(data, isPagesArray)
    if (!pages || pages.length === 0) {
      throw new SourceError(
        `OlympusXYZ: no pages found for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return pages.map(p => ({ url: p }))
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * GET a URL and return the response body as HTML text.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on unreadable body.
   */
  private async fetchHtml(url: string): Promise<string> {
    const response = await this.client.request(url)
    assertOk(response, 'OlympusXYZ', url)

    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `OlympusXYZ: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`OlympusXYZ: empty body from ${url}`, 'PARSE_ERROR')
    }
    return text
  }

  /**
   * GET a URL and parse the response body as JSON.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on non-JSON body.
   */
  private async fetchJson<T>(url: string): Promise<T> {
    const response = await this.client.request(url, {
      headers: { Accept: 'application/json' },
    })
    assertOk(response, 'OlympusXYZ', url)

    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `OlympusXYZ: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`OlympusXYZ: empty body from ${url}`, 'PARSE_ERROR')
    }
    try {
      return JSON.parse(text) as T
    } catch (err) {
      throw new SourceError(
        `OlympusXYZ: non-JSON body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
  }
}
