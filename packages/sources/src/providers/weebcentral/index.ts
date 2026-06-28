// WeebCentral source adapter.
//
// Scrapes https://weebcentral.com — a scanlation host built on HTMX. Most of its
// data endpoints return HTML fragments (not JSON) intended to be swapped into
// the page, so search results, the full chapter list, and the chapter image
// list are all parsed with cheerio. The site also requires HTMX-specific request
// headers (`HX-Request`, `HX-Target`, `HX-Current-URL`) — without them the
// endpoints serve the full page shell instead of the fragment.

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

/** Default base URL for the WeebCentral site. */
const DEFAULT_BASE_URL = 'https://weebcentral.com'

/** Browser-like User-Agent — the site blocks bare/default fetch clients. */
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0'

/** Page size used by WeebCentral's search endpoint. */
const SEARCH_PAGE_SIZE = 32

/** Constructor options for {@link WeebCentralSource}. */
export interface WeebCentralSourceOptions {
  /** Override the global `fetch` (useful for tests / Workers injection). */
  fetch?: typeof fetch
  /** Override the site base URL. Defaults to `https://weebcentral.com`. */
  baseUrl?: string
  /** Request timeout in ms. Default 20_000. */
  timeoutMs?: number
  /** Override the User-Agent header. */
  userAgent?: string
}

/**
 * WeebCentral manga source.
 *
 * Scrapes weebcentral.com by consuming its HTMX fragment endpoints: search
 * (`/search/data`), the full chapter list (`/series/{id}/full-chapter-list`),
 * and chapter images (`/chapters/{id}/images`). Implements the `MangaSource`
 * contract.
 *
 * @example
 * ```ts
 * const weeb = new WeebCentralSource()
 * const { data } = await weeb.searchManga('kingdom')
 * const manga = await weeb.getManga(data[0].id)
 * const chapters = await weeb.getMangaChapters(data[0].id)
 * const pages = await weeb.getChapterPages(chapters.data[0].id)
 * ```
 */
export class WeebCentralSource implements MangaSource {
  readonly id = 'weebcentral'
  readonly name = 'WeebCentral'

  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly userAgent: string

  /**
   * @param options - Optional overrides (fetch, baseUrl, timeoutMs, userAgent).
   */
  constructor(options: WeebCentralSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.timeoutMs = options.timeoutMs ?? 20_000
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
  }

  /**
   * Search the WeebCentral catalog via its HTMX search-data endpoint.
   *
   * @param query - Title search string.
   * @param options - Optional `limit`/`offset`, mapped onto the site's
   *   `limit`/`offset` query params (one page = up to 32 results).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is the
   *   count of results returned for this page (the endpoint exposes no grand total).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network/HTTP failure,
   *   'PARSE_ERROR' if the response cannot be parsed.
   *
   * @example
   * ```ts
   * const { data } = await source.searchManga('berserk', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const limit = options.limit ?? SEARCH_PAGE_SIZE
    const offset = Math.max(0, options.offset ?? 0)

    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      text: query,
      sort: 'Best Match',
      order: 'Descending',
      official: 'Any',
      anime: 'Any',
      adult: 'Any',
      display_mode: 'Full Display',
    })
    const url = `${this.baseUrl}/search/data?${params.toString()}`
    const currentUrl = `${this.baseUrl}/search?text=${encodeURIComponent(query)}&sort=Best+Match&order=Descending&official=Any&anime=Any&adult=Any&display_mode=Full+Display`

    const html = await this.fetchHtml(url, {
      'HX-Request': 'true',
      'HX-Current-URL': currentUrl,
    })

    const $ = load(html)
    const results: SourceSearchResult[] = []

    $('article.bg-base-300').each((_, el) => {
      const $el = $(el)
      const link = $el.find('section a').first()
      const href = link.attr('href') ?? ''
      const id = href.split('/series/')[1] ?? ''
      if (!id) return

      const title =
        $el.find('section.hidden.lg\\:block .tooltip a').text().trim()
        || $el.find('section a .text-ellipsis').text().trim()
      const cover =
        $el.find('picture source').first().attr('srcset')
        || $el.find('picture img').attr('src')
        || null

      if (title) {
        results.push({
          id,
          title,
          description: null,
          coverUrl: cover ? this.absolutize(cover) : null,
          status: null,
          tags: [],
        })
      }
    })

    return { data: results, total: results.length }
  }

  /**
   * Fetch full metadata for one series.
   *
   * @param mangaId - WeebCentral series id, optionally with a `/Title` suffix
   *   (the site uses ids like `01J76XY7VSG3R5ANYPDWTXDVP6/Kingdom`).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure,
   *   'NOT_FOUND' if the series page has no title.
   *
   * @example
   * ```ts
   * const manga = await source.getManga('01J76XY7VSG3R5ANYPDWTXDVP6/Kingdom')
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const html = await this.fetchHtml(`${this.baseUrl}/series/${mangaId.replace(/^\//, '')}`)
    const $ = load(html)

    const title =
      $('h1.text-2xl.font-bold').first().text().trim()
      || $('h1').first().text().trim()
    if (!title) {
      throw new SourceError(`WeebCentral manga not found: ${mangaId}`, 'NOT_FOUND')
    }

    const cover =
      $('picture source').attr('srcset')
      || $('picture img').attr('src')
      || null
    const description = $('strong:contains("Description")').parent().find('p').text().trim() || null

    const author = $('strong:contains("Author(s)")').parent().find('a').map((_, el) => $(el).text().trim()).get().join(', ') || null
    const tags = $('strong:contains("Tags(s)")').parent().find('a')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter((t): t is string => Boolean(t))

    const statusText = $('strong:contains("Status")').parent().find('a').text().trim()

    return {
      id: mangaId,
      title,
      description,
      status: mapWeebStatus(statusText) ?? MangaStatus.Ongoing,
      tags,
      author,
      artist: null,
      coverUrl: cover ? this.absolutize(cover) : null,
      translations: singleLanguageTranslations(title, description, tags),
    }
  }

  /**
   * List chapters for a series via the full-chapter-list HTMX endpoint.
   *
   * @param mangaId - WeebCentral series id. Any `/Title` suffix is stripped
   *   before building the chapter-list URL (the endpoint wants just the id).
   * @param options - Optional `language` filter (WeebCentral is English-only;
   *   any non-`en` requested language returns an empty set).
   * @returns Promise of `{ data: SourceChapter[]; total }`, newest-first as
   *   delivered by the site.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure.
   *
   * @example
   * ```ts
   * const { data } = await source.getMangaChapters('01J76XY7VSG3R5ANYPDWTXDVP6/Kingdom')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    if (options.language && !matchesEnglish(options.language)) {
      return { data: [], total: 0 }
    }

    const cleanId = mangaId.split('/')[0]
    const url = `${this.baseUrl}/series/${cleanId}/full-chapter-list`
    const html = await this.fetchHtml(url, {
      'HX-Request': 'true',
      'HX-Target': 'chapter-list',
      'HX-Current-URL': `${this.baseUrl}/series/${mangaId}`,
    })

    const $ = load(html)
    const chapters: SourceChapter[] = []

    $('a[href*="/chapters/"]').each((_, el) => {
      const $el = $(el)
      const href = $el.attr('href') ?? ''
      const chapterId = href.split('/chapters/')[1]
      if (!chapterId) return

      const label = $el.find('span.grow span').first().text().trim()
      const chapterNumber = parseChapterNumber(label)

      chapters.push({
        id: chapterId,
        title: label || `Chapter ${chapterNumber}`,
        chapterNumber,
        language: 'en',
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: 'weebcentral',
        volume: null,
        externalUrl: null,
      })
    })

    return { data: chapters, total: chapters.length }
  }

  /**
   * Fetch the ordered image URLs for one chapter via the images HTMX endpoint.
   *
   * @param chapterId - WeebCentral chapter id (the `id` returned by
   *   {@link getMangaChapters}).
   * @returns Promise of `SourceChapterPage[]` in page order. Broken-image
   *   placeholders are filtered out.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure.
   *
   * @example
   * ```ts
   * const pages = await source.getChapterPages('01K8VEAEHDBSVQ6PJ3MNBDH7D7')
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const url = `${this.baseUrl}/chapters/${chapterId.replace(/^\//, '')}/images?is_prev=False&current_page=1&reading_style=long_strip`
    const html = await this.fetchHtml(url, {
      Referer: `${this.baseUrl}/chapters/${chapterId}`,
      'HX-Request': 'true',
      'HX-Current-URL': `${this.baseUrl}/chapters/${chapterId}`,
    })

    const $ = load(html)
    const pages: SourceChapterPage[] = []

    $('img').each((_, el) => {
      const src = $(el).attr('src')
      if (!src || src.includes('broken_image.jpg')) return
      pages.push({ url: this.absolutize(src) })
    })

    return pages
  }

  /**
   * Fetch a URL and return the response body as text.
   *
   * @param url - Absolute URL to fetch.
   * @param extraHeaders - Additional headers merged on top of the browser defaults.
   * @returns Promise of the HTML body string.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on 429.
   */
  private async fetchHtml(url: string, extraHeaders: Record<string, string> = {}): Promise<string> {
    let response: Response
    try {
      response = await this.fetchFn(url, {
        headers: {
          'User-Agent': this.userAgent,
          Accept: '*/*',
          'Accept-Language': 'en-US,en;q=0.9',
          'Sec-Fetch-Dest': 'empty',
          'Sec-Fetch-Mode': 'cors',
          'Sec-Fetch-Site': 'same-origin',
          Connection: 'keep-alive',
          ...extraHeaders,
        },
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `WeebCentral network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError('WeebCentral rate limited (429)', 'RATE_LIMITED')
    }
    if (!response.ok) {
      throw new SourceError(
        `WeebCentral HTTP ${response.status} ${response.statusText}`,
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
 * Map a WeebCentral status label to the local {@link MangaStatus} enum.
 *
 * @param status - Raw status text from the site (e.g. `"Ongoing"`, `"Complete"`).
 * @returns The matching MangaStatus, or `null` if no status was present.
 */
function mapWeebStatus(status: string): MangaStatus | null {
  const normalized = status.toLowerCase().trim()
  if (!normalized) return null
  if (normalized === 'complete' || normalized === 'completed') return MangaStatus.Completed
  if (normalized === 'ongoing') return MangaStatus.Ongoing
  if (normalized === 'hiatus') return MangaStatus.Hiatus
  if (normalized === 'canceled' || normalized === 'cancelled' || normalized === 'dropped') {
    return MangaStatus.Cancelled
  }
  return null
}

/** Parse a chapter number from a chapter label like `"Chapter 123"`. Defaults to 0. */
function parseChapterNumber(label: string): number {
  const match = label.match(/[\d.]+/)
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
