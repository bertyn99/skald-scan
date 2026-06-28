// AsuraScans source adapter.
//
// Scrapes https://asuracomic.net — a scanlation host that renders its catalog,
// series pages, and chapter reader as server-side HTML with chapter/page lists
// embedded as JSON inside <script>-adjacent JS. We parse with cheerio/slim and
// pull the embedded JSON out with targeted regex (the site has no JSON API).
//
// The adapter owns every Asura-specific selector and is the only place that
// knows what an AsuraScans URL looks like. Services consume it through the
// MangaSource interface.

import { load } from 'cheerio/slim'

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

/** Default base URL for the AsuraScans site. */
const DEFAULT_BASE_URL = 'https://asuracomic.net'

/** Browser-like User-Agent — the site 403s bare fetch clients. */
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

/** Page size used by the site's search pagination. */
const SEARCH_PAGE_SIZE = 18

/** Constructor options for {@link AsuraScansSource}. */
export interface AsuraScansSourceOptions {
  /** Override the global `fetch` (useful for tests / Workers injection). */
  fetch?: typeof fetch
  /** Override the site base URL. Defaults to `https://asuracomic.net`. */
  baseUrl?: string
  /** Request timeout in ms. Default 20_000. */
  timeoutMs?: number
  /** Override the User-Agent header. */
  userAgent?: string
}

/** Shape of a chapter entry embedded in a series page's JS. */
interface AsuraEmbeddedChapter {
  name: string
  title: string
  id: string
  published_at: string
}

/** Shape of a page entry embedded in a chapter reader page's JS. */
interface AsuraEmbeddedPage {
  order: number | string
  url: string
}

/**
 * AsuraScans manga source.
 *
 * Scrapes asuracomic.net: search results, series metadata (with an embedded
 * chapter list), and chapter reader pages (embedded page list). Implements the
 * `MangaSource` contract so it can be swapped in alongside MangaDex/AniList.
 *
 * @example
 * ```ts
 * const asura = new AsuraScansSource()
 * const { data } = await asura.searchManga('solo leveling')
 * const manga = await asura.getManga(data[0].id)
 * const chapters = await asura.getMangaChapters(data[0].id)
 * const pages = await asura.getChapterPages(chapters.data[0].id)
 * ```
 */
export class AsuraScansSource implements MangaSource {
  readonly id = 'asurascans'
  readonly name = 'AsuraScans'

  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly userAgent: string

  /**
   * @param options - Optional overrides (fetch, baseUrl, timeoutMs, userAgent).
   */
  constructor(options: AsuraScansSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.timeoutMs = options.timeoutMs ?? 20_000
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
  }

  /**
   * Search the AsuraScans catalog.
   *
   * @param query - Title search string (case-insensitive, lower-cased before sending).
   * @param options - Optional `limit`/`offset`. One site page = ~18 results; we
   *   map `offset` onto the site's `page` param and trim to `limit`.
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is the
   *   count of results on the fetched page (the site does not expose a grand total).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network/HTTP failure,
   *   'PARSE_ERROR' if the response cannot be parsed.
   *
   * @example
   * ```ts
   * const { data } = await source.searchManga('omniscient', { limit: 5 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const limit = Math.max(1, options.limit ?? SEARCH_PAGE_SIZE)
    const offset = Math.max(0, options.offset ?? 0)
    const page = Math.floor(offset / limit) + 1

    const url = `${this.baseUrl}/series?page=${page}&name=${encodeURIComponent(query.toLowerCase())}`
    const html = await this.fetchHtml(url)

    const $ = load(html)
    const results: SourceSearchResult[] = []

    $('.grid.grid-cols-2.gap-3.p-4 > a').each((_, el) => {
      const $el = $(el)
      const href = $el.attr('href') ?? ''
      const id = href.replace(/^\//, '')
      const title = $el.find('div > div > div:nth-child(2) > span:nth-child(1)').text().trim()
      const cover = $el.find('div > div > div:nth-child(1) > img').attr('src') ?? null
      const statusText = $el.find('div > div > div:nth-child(1) > span').text().trim()

      if (id && title) {
        results.push({
          id,
          title,
          description: null,
          coverUrl: cover ? this.absolutize(cover) : null,
          status: mapAsuraStatus(statusText),
          tags: [],
        })
      }
    })

    return { data: results, total: results.length }
  }

  /**
   * Fetch full metadata for one series.
   *
   * @param mangaId - Series path (the `id` returned by {@link searchManga}),
   *   e.g. `series/solo-leveling`.
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure,
   *   'NOT_FOUND' if the series page has no title, 'PARSE_ERROR' on bad shape.
   *
   * @example
   * ```ts
   * const manga = await source.getManga('series/solo-leveling')
   * console.log(manga.title, manga.author)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const url = `${this.baseUrl}/${mangaId.replace(/^\//, '')}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const title = $('.text-xl.font-bold:nth-child(1)').first().text().trim()
    if (!title) {
      throw new SourceError(`AsuraScans manga not found: ${mangaId}`, 'NOT_FOUND')
    }

    const cover = $('.relative.col-span-12.space-y-3.px-6').find('img').attr('src') ?? null
    const description = $('span.font-medium.text-sm').first().text().trim() || null
    const statusText = $('.relative.col-span-12.space-y-3.px-6')
      .find('div > div.flex.flex-row > div:nth-child(1) > h3:nth-child(2)')
      .text()
      .trim()
    const author = $('.grid.grid-cols-1.gap-5.mt-8 > div:nth-child(2) > h3:nth-child(2)').text().trim() || null
    const artist = $('.grid.grid-cols-1.gap-5.mt-8 > div:nth-child(3) > h3:nth-child(2)').text().trim() || null

    const tags = $('.space-y-1.pt-4 > div > button')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter((t): t is string => Boolean(t))

    return {
      id: mangaId,
      title,
      description,
      status: mapAsuraStatus(statusText) ?? MangaStatus.Ongoing,
      tags,
      author,
      artist,
      coverUrl: cover ? this.absolutize(cover) : null,
      translations: singleLanguageTranslations(title, description, tags),
    }
  }

  /**
   * List chapters for a series.
   *
   * AsuraScans embeds the chapter list as JSON in the series page, so this
   * fetches the same page as {@link getManga} and extracts the chapter array.
   *
   * @param mangaId - Series path (same as {@link getManga}).
   * @param options - Optional `language` filter (AsuraScans is English-only;
   *   any non-`en` requested language returns an empty set).
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure,
   *   'PARSE_ERROR' if the embedded chapter JSON cannot be parsed.
   *
   * @example
   * ```ts
   * const { data } = await source.getMangaChapters('series/solo-leveling')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    if (options.language && !matchesEnglish(options.language)) {
      return { data: [], total: 0 }
    }

    const url = `${this.baseUrl}/${mangaId.replace(/^\//, '')}`
    const html = await this.fetchHtml(url)

    const chapters = extractEmbeddedChapters(html)
    const data: SourceChapter[] = chapters.map((ch) => ({
      id: ch.id,
      title: ch.title ? ch.title : `Chapter ${ch.name}`,
      chapterNumber: parseChapterNumber(ch.name),
      language: 'en',
      pagesCount: 0,
      isUnavailable: false,
      scanlatorId: 'asurascans',
      volume: null,
      externalUrl: null,
    }))

    return { data, total: data.length }
  }

  /**
   * Fetch the ordered image URLs for one chapter.
   *
   * @param chapterId - Chapter identifier embedded in the series page (the `id`
   *   field of each chapter entry). The chapter reader page is fetched and its
   *   embedded page list is extracted.
   * @returns Promise of `SourceChapterPage[]` ordered by the site's `order` field.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure,
   *   'PARSE_ERROR' if the page list cannot be located in the response.
   *
   * @example
   * ```ts
   * const pages = await source.getChapterPages('series/solo-leveling/chapter-1')
   * console.log(pages.length, 'pages')
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const url = `${this.baseUrl}/series/${chapterId.replace(/^\/?series\//, '')}`
    const html = await this.fetchHtml(url)

    const embedded = extractEmbeddedPages(html)
    if (embedded.length === 0) {
      throw new SourceError(`AsuraScans: no pages found for chapter ${chapterId}`, 'PARSE_ERROR')
    }

    return embedded
      .slice()
      .sort((a, b) => Number(a.order) - Number(b.order))
      .map((page) => ({
        url: this.absolutize(page.url),
      }))
  }

  /**
   * Fetch a URL and return the response body as text.
   *
   * @param url - Absolute URL to fetch.
   * @returns Promise of the HTML body string.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on 429.
   */
  private async fetchHtml(url: string): Promise<string> {
    let response: Response
    try {
      response = await this.fetchFn(url, {
        headers: {
          'User-Agent': this.userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `AsuraScans network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError('AsuraScans rate limited (429)', 'RATE_LIMITED')
    }
    if (!response.ok) {
      throw new SourceError(
        `AsuraScans HTTP ${response.status} ${response.statusText}`,
        'UPSTREAM_ERROR',
      )
    }

    return response.text()
  }

  /** Resolve a possibly-relative URL against the site base URL. */
  private absolutize(href: string): string {
    if (/^https?:\/\//i.test(href)) return href
    if (href.startsWith('//')) return `https:${href}`
    return `${this.baseUrl}/${href.replace(/^\//, '')}`
  }
}

/**
 * Map an AsuraScans status label to the local {@link MangaStatus} enum.
 *
 * @param status - Raw status text from the site (e.g. `"Ongoing"`, `"Completed"`).
 * @returns The matching MangaStatus, or `null` if no status was present.
 */
function mapAsuraStatus(status: string): MangaStatus | null {
  const normalized = status.toLowerCase().trim()
  if (!normalized) return null
  switch (normalized) {
    case 'completed': return MangaStatus.Completed
    case 'ongoing': return MangaStatus.Ongoing
    case 'dropped': return MangaStatus.Cancelled
    case 'hiatus': return MangaStatus.Hiatus
    default: return null
  }
}

/** Parse a chapter number from a chapter name/string. Defaults to 0 if unparseable. */
function parseChapterNumber(name: string): number {
  const match = name.match(/[\d.]+/)
  if (!match) return 0
  const n = Number.parseFloat(match[0])
  return Number.isFinite(n) ? n : 0
}

/** Return true if the requested language(s) include English or are unspecified. */
function matchesEnglish(language: string | string[] | undefined): boolean {
  if (!language) return true
  const langs = Array.isArray(language) ? language : [language]
  return langs.some((l) => l.toLowerCase().startsWith('en') || l === 'en-US')
}

/** Build a single (English) translation block for this English-only site. */
function singleLanguageTranslations(
  title: string,
  description: string | null,
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  const descriptions: Record<string, string> = {}
  if (title) titles.en = title
  if (description) descriptions.en = description
  return {
    titles,
    descriptions,
    altTitles: {},
    tags: tags.length ? { en: tags } : {},
  }
}

/**
 * Pull the embedded chapter list out of a series page's HTML.
 *
 * AsuraScans renders `{"chapters": [{...}], ...}` inside inline JS. We collapse
 * newlines/escapes and match the `chapters` array.
 *
 * @throws {SourceError} 'PARSE_ERROR' if the array is present but not valid JSON.
 */
function extractEmbeddedChapters(html: string): AsuraEmbeddedChapter[] {
  const collapsed = html.replace(/\n/g, '').replace(/\\/g, '')
  const match = collapsed.match(/"chapters".*?:(\[\{.*?\}\]),/)
  if (!match) return []

  try {
    return JSON.parse(match[1]) as AsuraEmbeddedChapter[]
  } catch (err) {
    throw new SourceError('AsuraScans: failed to parse embedded chapter JSON', 'PARSE_ERROR', err)
  }
}

/**
 * Pull the embedded page list out of a chapter reader page's HTML.
 *
 * @throws {SourceError} 'PARSE_ERROR' if the array is present but not valid JSON.
 */
function extractEmbeddedPages(html: string): AsuraEmbeddedPage[] {
  const collapsed = html.replace(/\\/g, '')
  const match = collapsed.match(/pages.*?:(\[\{['"]order["'].*?\}\])/)
  if (!match) return []

  try {
    return JSON.parse(match[1]) as AsuraEmbeddedPage[]
  } catch (err) {
    throw new SourceError('AsuraScans: failed to parse embedded pages JSON', 'PARSE_ERROR', err)
  }
}
