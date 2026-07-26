// FlameComics (flamecomics.xyz) source adapter.
//
// FlameComics is a Next.js SSG site with clean JSON APIs. Search and chapter
// listing are served by `/api/series` and `/api/series/chapter/list`; manga
// detail metadata is embedded as JSON-LD in the `/series/<id>` HTML page; and
// chapter pages are rendered into `__NEXT_DATA__` on the chapter HTML page.
//
// All HTTP goes through the shared `HttpClient` (constructor-injectable for
// tests). HTML parsing uses the thin `node-html-parser` wrapper (`../../html`).

import { absolutize, load } from '../../html'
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

/** FlameComics base URL. */
const FLAME_BASE_URL = 'https://flamecomics.xyz'

/** FlameComics image CDN origin. */
const FLAME_CDN_URL = 'https://cdn.flamecomics.xyz'

/**
 * Shape of one entry in the `GET /api/series` listing response.
 */
interface FlameSeriesListItem {
  id: number
  label: string
  status: number
  image: string
  chapter_count: number
}

/**
 * Shape of one entry in the `GET /api/series/chapter/list` response.
 */
interface FlameChapterItem {
  token: string
  title: string
  cover: string | null
  chapter: string
  series_id: number
  release_date: string | null
  edit_time: string | null
}

interface FlameChapterListResponse {
  chapters: FlameChapterItem[]
}

/**
 * Shape of a single image inside `__NEXT_DATA__.props.pageProps.chapter.images`.
 * Keys are opaque ordinals; `decoy === true` flags "Read on Flame" ad pages.
 */
interface FlameChapterImage {
  image: string
  name: string
  width: number
  height: number
  decoy?: boolean
}

/** Options accepted by the FlameComics source constructor. */
export interface FlameComicsSourceOptions {
  /** Override the base URL (default `https://flamecomics.xyz`). */
  baseUrl?: string
  /** Override the CDN URL (default `https://cdn.flamecomics.xyz`). */
  cdnUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

/**
 * Map a FlameComics status code to the local enum.
 *
 * FlameComics encodes status as a number: 1=Ongoing, 2=Completed, 3=Hiatus,
 * 4=Cancelled. String equivalents ("1".."4") are also accepted. We default to
 * Ongoing for anything we don't recognise.
 */
function mapFlameStatus(status: number | string | undefined): MangaStatus {
  if (status === 1 || status === '1') return MangaStatus.Ongoing
  if (status === 2 || status === '2') return MangaStatus.Completed
  if (status === 3 || status === '3') return MangaStatus.Hiatus
  if (status === 4 || status === '4') return MangaStatus.Cancelled
  return MangaStatus.Ongoing
}

/** Build the per-language translations map. FlameComics is English-only. */
function buildTranslations(
  title: string,
  description: string | null,
  altTitles: string[],
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (title) titles.en = title

  const descriptions: Record<string, string> = {}
  if (description) descriptions.en = description

  const altTitlesMap: Record<string, string[]> = {}
  if (altTitles.length > 0) altTitlesMap.en = altTitles

  const tagsMap: Record<string, string[]> = {}
  if (tags.length > 0) tagsMap.en = tags

  return { titles, descriptions, altTitles: altTitlesMap, tags: tagsMap }
}

/**
 * FlameComics manga source.
 *
 * Reads `flamecomics.xyz` for search, manga detail, chapter listings, and
 * chapter pages. All four `MangaSource` methods are implemented, making this a
 * `FULL` priority source. The site exposes English content only.
 *
 * Chapter ids are encoded as `<seriesId>_<chapterToken>` so that
 * {@link FlameComicsSource.getChapterPages} can recover both the series id and
 * the chapter token needed to build the chapter page URL.
 *
 * @example
 * ```ts
 * const flame = new FlameComicsSource()
 * const { data } = await flame.searchManga('one piece')
 * const manga = await flame.getManga(data[0].id)
 * const chapters = await flame.getMangaChapters(manga.id)
 * const pages = await flame.getChapterPages(chapters.data[0].id)
 * ```
 */
export class FlameComicsSource implements MangaSource {
  readonly id = 'flamecomics'
  readonly name = 'FlameComics'

  private readonly baseUrl: string
  private readonly cdnUrl: string
  private readonly client: HttpClient

  /**
   * @param options - Optional overrides (baseUrl, cdnUrl, fetch, timeoutMs).
   */
  constructor(options: FlameComicsSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? FLAME_BASE_URL
    this.cdnUrl = options.cdnUrl ?? FLAME_CDN_URL
    this.client = new HttpClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs,
      headers: {
        Accept: 'application/json, text/html, */*',
        'User-Agent': SKALD_USER_AGENT,
        Referer: this.baseUrl,
      },
    })
  }

  /**
   * Search FlameComics' catalogue.
   *
   * GETs `${baseUrl}/api/series?page=1` which returns the full series list as a
   * JSON array — FlameComics does not support server-side filtering, so we
   * filter client-side by case-insensitive substring match on `label`, then
   * apply `options.limit` / `options.offset` via slicing.
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset }`. `contentRating` is ignored
   *   (FlameComics does not expose a content-rating filter).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is the
   *   number of series matching the query (pre-slice).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on unreadable JSON body.
   *
   * @example
   * ```ts
   * const { data } = await flame.searchManga('return of the mount', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const url = `${this.baseUrl}/api/series?page=1`
    const all = await this.fetchJson<FlameSeriesListItem[]>(url, 'FlameComics')

    const needle = query.trim().toLowerCase()
    const matched: SourceSearchResult[] = []
    for (const series of Array.isArray(all) ? all : []) {
      const title = (series.label ?? '').trim()
      if (!title) continue
      if (needle && !title.toLowerCase().includes(needle)) continue

      const coverRaw = series.image ?? ''
      const coverUrl = coverRaw ? absolutize(this.cdnUrl, coverRaw) : null

      matched.push({
        id: String(series.id),
        title,
        description: null,
        coverUrl,
        status: mapFlameStatus(series.status),
        tags: [],
        chapterCount: series.chapter_count ?? null
      })
    }

    const offset = Math.max(0, options.offset ?? 0)
    const limit = options.limit && options.limit > 0 ? options.limit : matched.length
    const sliced = matched.slice(offset, offset + limit)

    return { data: finalizeSearchResults(sliced), total: matched.length }
  }

  /**
   * Fetch metadata for one FlameComics title.
   *
   * GETs the series HTML page `${baseUrl}/series/<id>` and parses the embedded
   * `<script type="application/ld+json">` block for name, description, image,
   * genre, author, and illustrator. The publication status is read from the
   * `/api/series` listing (matched by id) since JSON-LD does not carry it.
   *
   * @param mangaId - FlameComics series id (numeric string).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the page has no JSON-LD block
   *   (the canonical "this manga doesn't exist" signal), 'UPSTREAM_ERROR' on
   *   network failure / non-2xx, 'PARSE_ERROR' on unreadable body / JSON.
   *
   * @example
   * ```ts
   * const manga = await flame.getManga('42')
   * console.log(manga.title, manga.tags)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const seriesUrl = `${this.baseUrl}/series/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(seriesUrl)
    const $ = load(html)

    const ldNode = $.find('script[type="application/ld+json"]').first()
    const ldRaw = ldNode.length > 0 ? ldNode.text().trim() : ''
    if (!ldRaw) {
      throw new SourceError(
        `FlameComics: manga ${mangaId} not found (no JSON-LD on page)`,
        'NOT_FOUND',
      )
    }

    let ld: Record<string, unknown>
    try {
      ld = JSON.parse(ldRaw) as Record<string, unknown>
    } catch (err) {
      throw new SourceError(
        `FlameComics: failed to parse JSON-LD for ${mangaId}`,
        'PARSE_ERROR',
        err,
      )
    }

    const title = typeof ld.name === 'string' ? ld.name.trim() : ''
    if (!title) {
      throw new SourceError(
        `FlameComics: manga ${mangaId} has no name in JSON-LD`,
        'NOT_FOUND',
      )
    }

    const description = typeof ld.description === 'string' && ld.description.trim().length > 0
      ? ld.description.trim()
      : null

    const imageRaw = typeof ld.image === 'string' ? ld.image : ''
    const coverUrl = imageRaw ? absolutize(this.cdnUrl, imageRaw) : null

    const tags = Array.isArray(ld.genre)
      ? ld.genre.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
      : []

    const author = pickPersonName(ld.author)
    const artist = pickPersonName(ld.illustrator)

    // Status is not part of JSON-LD; look it up via the /api/series listing.
    const status = await this.resolveStatus(mangaId)

    const altTitles: string[] = []
    const altRaw = ld.alternativeHeadline
    if (Array.isArray(altRaw)) {
      for (const a of altRaw) {
        if (typeof a === 'string' && a.trim()) altTitles.push(a.trim())
      }
    } else if (typeof altRaw === 'string' && altRaw.trim()) {
      altTitles.push(...altRaw.split(',').map(s => s.trim()).filter(Boolean))
    }

    return {
      id: mangaId,
      title,
      description,
      status,
      tags,
      author,
      artist,
      coverUrl,
      translations: buildTranslations(title, description, altTitles, tags),
      // FlameComics is English scanlation of Japanese titles — seed stays 0.
      originFormat: 'manga',
      isWebtoon: false,
      contentRating: 'safe'
    }
  }

  /**
   * List chapters for a FlameComics title.
   *
   * GETs `${baseUrl}/api/series/chapter/list?series_id=<id>` which returns a
   * JSON object with a `chapters` array. Chapters are sorted by chapter number
   * descending (latest first) to match the on-site reading order.
   *
   * Each chapter's `id` is encoded as `<seriesId>_<chapterToken>` so that
   * {@link FlameComicsSource.getChapterPages} can rebuild the chapter URL.
   *
   * @param mangaId - FlameComics series id.
   * @param options - Reserved. FlameComics is single-language (English) so the
   *   `language` filter is applied client-side by comparing against `'en'`.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'NOT_FOUND' if the response has no chapters,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' on
   *   unreadable JSON body.
   *
   * @example
   * ```ts
   * const { data } = await flame.getMangaChapters('42')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const url = `${this.baseUrl}/api/series/chapter/list?series_id=${encodeURIComponent(mangaId)}`
    const body = await this.fetchJson<FlameChapterListResponse>(url, 'FlameComics')
    const raw = Array.isArray(body?.chapters) ? body.chapters : []

    const langs = normalizeLanguages(options.language)
    const filterLangs = langs.size > 0

    const chapters: SourceChapter[] = []
    for (const ch of raw) {
      if (!ch.token) continue
      const chapterNumber = Number.parseFloat(ch.chapter ?? '')
      if (!Number.isFinite(chapterNumber)) continue

      const language = 'en'
      if (filterLangs && !langs.has(language)) continue

      chapters.push({
        id: `${mangaId}_${ch.token}`,
        title: typeof ch.title === 'string' && ch.title.trim().length > 0 ? ch.title.trim() : null,
        chapterNumber,
        language,
        pagesCount: 0, // FlameComics does not surface page counts on the list API.
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null,
      })
    }

    chapters.sort((a, b) => b.chapterNumber - a.chapterNumber)

    if (chapters.length === 0) {
      throw new SourceError(
        `FlameComics: no chapters found for series ${mangaId}`,
        'NOT_FOUND',
      )
    }

    return { data: chapters, total: chapters.length }
  }

  /**
   * Scrape the ordered image URLs for one FlameComics chapter.
   *
   * Expects `chapterId` in the encoded `<seriesId>_<chapterToken>` form
   * produced by {@link FlameComicsSource.getMangaChapters}. GETs the chapter
   * HTML page `${baseUrl}/series/<seriesId>/<chapterToken>` and parses the
   * embedded `__NEXT_DATA__` JSON for `props.pageProps.chapter.images`. Entries
   * flagged `decoy === true` ("Read on Flame" ad pages) are skipped. Each
   * remaining image becomes
   * `${cdnUrl}/uploads/images/series/<seriesId>/<chapterToken>/<image.name>?<edit_time>`.
   *
   * @param chapterId - Encoded `<seriesId>_<chapterToken>` (from
   *   `SourceChapter.id`).
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if the chapter id is malformed or no
   *   non-decoy images are present, 'UPSTREAM_ERROR' on network failure /
   *   non-2xx, 'PARSE_ERROR' on unreadable body / `__NEXT_DATA__` JSON.
   *
   * @example
   * ```ts
   * const pages = await flame.getChapterPages(chapters.data[0].id)
   * console.log(pages.length)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const sep = chapterId.indexOf('_')
    if (sep <= 0 || sep >= chapterId.length - 1) {
      throw new SourceError(
        `FlameComics: malformed chapter id "${chapterId}" (expected "<seriesId>_<token>")`,
        'NOT_FOUND',
      )
    }
    const seriesId = chapterId.slice(0, sep)
    const chapterToken = chapterId.slice(sep + 1)

    const url = `${this.baseUrl}/series/${encodeURIComponent(seriesId)}/${encodeURIComponent(chapterToken)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const ndNode = $.find('script#__NEXT_DATA__').first()
    const ndRaw = ndNode.length > 0 ? ndNode.text().trim() : ''
    if (!ndRaw) {
      throw new SourceError(
        `FlameComics: no __NEXT_DATA__ for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    let nd: Record<string, unknown>
    try {
      nd = JSON.parse(ndRaw) as Record<string, unknown>
    } catch (err) {
      throw new SourceError(
        `FlameComics: failed to parse __NEXT_DATA__ for ${chapterId}`,
        'PARSE_ERROR',
        err,
      )
    }

    const props = (nd.props as Record<string, unknown> | undefined) ?? {}
    const pageProps = (props.pageProps as Record<string, unknown> | undefined) ?? {}
    const chapter = (pageProps.chapter as Record<string, unknown> | undefined) ?? {}
    const editTime = typeof chapter.edit_time === 'string' ? chapter.edit_time : ''
    const images = chapter.images as Record<string, FlameChapterImage> | undefined

    const pages: SourceChapterPage[] = []
    if (images && typeof images === 'object') {
      const ordered = Object.entries(images).sort(
        ([a], [b]) => Number.parseInt(a, 10) - Number.parseInt(b, 10),
      )
      for (const [, img] of ordered) {
        if (!img || img.decoy === true) continue
        const name = typeof img.name === 'string' ? img.name : ''
        if (!name) continue
        const query = editTime ? `?${editTime}` : ''
        pages.push({
          url: `${this.cdnUrl}/uploads/images/series/${seriesId}/${chapterToken}/${name}${query}`,
        })
      }
    }

    if (pages.length === 0) {
      throw new SourceError(
        `FlameComics: no pages found for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return pages
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * Look up the publication status of a series by scanning the `/api/series`
   * listing. Falls back to `Ongoing` if the series is not found upstream.
   */
  private async resolveStatus(mangaId: string): Promise<MangaStatus> {
    try {
      const url = `${this.baseUrl}/api/series?page=1`
      const list = await this.fetchJson<FlameSeriesListItem[]>(url, 'FlameComics')
      if (Array.isArray(list)) {
        const match = list.find(s => String(s.id) === String(mangaId))
        if (match) return mapFlameStatus(match.status)
      }
    } catch {
      // Status is best-effort — fall through to Ongoing on any error.
    }
    return MangaStatus.Ongoing
  }

  /**
   * GET a URL and return the response body as HTML text.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on unreadable body.
   */
  private async fetchHtml(url: string): Promise<string> {
    const response = await this.client.request(url)
    assertOk(response, 'FlameComics', url)

    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `FlameComics: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`FlameComics: empty body from ${url}`, 'PARSE_ERROR')
    }
    return text
  }

  /**
   * GET a URL and return the response body parsed as JSON.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on unreadable / non-JSON body.
   */
  private async fetchJson<T>(url: string, label: string): Promise<T> {
    const response = await this.client.get(url, { responseType: 'json' })
    assertOk(response, label, url)

    const data = response._data
    if (data === undefined || data === null) {
      throw new SourceError(
        `${label}: empty JSON body from ${url}`,
        'PARSE_ERROR',
      )
    }
    return data as T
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

/**
 * Extract the first person/organisation name from a JSON-LD author/illustrator
 * field. Accepts a string, a `{name}` object, an array of either, or
 * `{name: string[]}`. Returns `null` if no usable name is found.
 */
function pickPersonName(
  field: unknown,
): string | null {
  if (!field) return null

  const fromObj = (obj: Record<string, unknown>): string | null => {
    const name = obj.name
    if (typeof name === 'string' && name.trim()) return name.trim()
    if (Array.isArray(name)) {
      const first = name.find((n): n is string => typeof n === 'string' && n.trim().length > 0)
      return first ? first.trim() : null
    }
    return null
  }

  if (typeof field === 'string') {
    const t = field.trim()
    return t.length > 0 ? t : null
  }

  if (Array.isArray(field)) {
    for (const entry of field) {
      if (typeof entry === 'string' && entry.trim()) return entry.trim()
      if (entry && typeof entry === 'object') {
        const n = fromObj(entry as Record<string, unknown>)
        if (n) return n
      }
    }
    return null
  }

  if (typeof field === 'object') {
    return fromObj(field as Record<string, unknown>)
  }

  return null
}
