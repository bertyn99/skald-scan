// MangaKakalot source adapter.
//
// Talks to https://www.mangakakalot.gg. The site is a hybrid: search, series
// metadata, and chapter reader pages are server-rendered HTML (parsed with
// cheerio), while the chapter list is served as JSON from
// `/api/manga/{id}/chapters`. The host sits behind Cloudflare, so we send
// browser-like headers and a Referer and retry once on challenge responses.
//
// The adapter owns every MangaKakalot-specific selector/URL and is the only
// place that knows what a MangaKakalot URL looks like.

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

/** Default base URL for the MangaKakalot site. */
const DEFAULT_BASE_URL = 'https://www.mangakakalot.gg'

/** Browser-like User-Agent — Cloudflare challenges bare/default clients. */
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

/** Results per search page on MangaKakalot. */
const SEARCH_PAGE_SIZE = 30

/** Constructor options for {@link MangaKakalotSource}. */
export interface MangaKakalotSourceOptions {
  /** Override the global `fetch` (useful for tests / Workers injection). */
  fetch?: typeof fetch
  /** Override the site base URL. Defaults to `https://www.mangakakalot.gg`. */
  baseUrl?: string
  /** Request timeout in ms. Default 25_000. */
  timeoutMs?: number
  /** Override the User-Agent header. */
  userAgent?: string
}

/** A single chapter entry from the `/api/manga/{id}/chapters` endpoint. */
interface MangaKakalotApiChapter {
  chapter_slug: string
  chapter_name: string
  chapter_num: number | string
  view?: number | string
  updated_at?: string
}

/** Envelope returned by the chapters JSON endpoint. */
interface MangaKakalotChaptersResponse {
  data?: {
    chapters?: MangaKakalotApiChapter[]
  }
}

/**
 * MangaKakalot manga source.
 *
 * Implements the `MangaSource` contract against mangakakalot.gg: HTML scraping
 * for search, series metadata, and chapter reader pages, plus the JSON chapters
 * API for the chapter list. Sends browser-like headers to pass Cloudflare.
 *
 * @example
 * ```ts
 * const mk = new MangaKakalotSource()
 * const { data } = await mk.searchManga('one piece')
 * const manga = await mk.getManga(data[0].id)
 * const chapters = await mk.getMangaChapters(data[0].id)
 * const pages = await mk.getChapterPages(chapters.data[0].id)
 * ```
 */
export class MangaKakalotSource implements MangaSource {
  readonly id = 'mangakakalot'
  readonly name = 'MangaKakalot'

  private readonly fetchFn: typeof fetch
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly userAgent: string

  /**
   * @param options - Optional overrides (fetch, baseUrl, timeoutMs, userAgent).
   */
  constructor(options: MangaKakalotSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.timeoutMs = options.timeoutMs ?? 25_000
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
  }

  /**
   * Search the MangaKakalot catalog.
   *
   * @param query - Title search string. Dashes are converted to underscores to
   *   match the site's slug format.
   * @param options - Optional `limit`/`offset`, mapped onto the site's `page`
   *   param (one page ≈ 30 results).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is the
   *   count of results on the fetched page.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network/HTTP failure or a
   *   persistent Cloudflare challenge, 'PARSE_ERROR' on bad HTML.
   *
   * @example
   * ```ts
   * const { data } = await source.searchManga('naruto', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const limit = Math.max(1, options.limit ?? SEARCH_PAGE_SIZE)
    const offset = Math.max(0, options.offset ?? 0)
    const page = Math.floor(offset / limit) + 1

    const slug = query.replace(/-/g, '_')
    const url = `${this.baseUrl}/search/story/${encodeURIComponent(slug)}?page=${page}`
    const html = await this.fetchHtml(url)

    const $ = load(html)
    const results: SourceSearchResult[] = []

    $('.panel_story_list .story_item').each((_, el) => {
      const $el = $(el)
      const href = $el.find('a').first().attr('href') ?? ''
      const id = lastPathSegment(href)
      const title = $el.find('h3 a').text().trim()
      const cover = $el.find('a:first img').attr('src') ?? null

      if (id && title) {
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
   * Fetch full metadata for one series (HTML scrape).
   *
   * @param mangaId - MangaKakalot manga id (the `id` returned by
   *   {@link searchManga}).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure,
   *   'NOT_FOUND' if the series page has no title.
   *
   * @example
   * ```ts
   * const manga = await source.getManga('naruto_db9999')
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const html = await this.fetchHtml(`${this.baseUrl}/manga/${mangaId.replace(/^\//, '')}`)
    const $ = load(html)

    const root = $('.manga-info-top')
    const title = root.find('.manga-info-text li:eq(0) h1').text().trim()
    if (!title) {
      throw new SourceError(`MangaKakalot manga not found: ${mangaId}`, 'NOT_FOUND')
    }

    const cover = root.find('.manga-info-pic img').attr('src') ?? null
    const author = root.find('.manga-info-text li:eq(1) a').text().trim() || null
    const statusText = root.find('.manga-info-text li:eq(2)').text().split(':')[1]?.trim() ?? ''
    const description = $('#noidungm').text().trim() || null
    const genresText = root.find('.manga-info-text li:eq(6)').text().split(':')[1]?.trim() ?? ''
    const tags = genresText.split(',').map((g) => g.trim()).filter(Boolean)

    return {
      id: mangaId,
      title,
      description,
      status: mapMangaKakalotStatus(statusText),
      tags,
      author,
      artist: null,
      coverUrl: cover ? this.absolutize(cover) : null,
      translations: singleLanguageTranslations(title, description, tags),
    }
  }

  /**
   * List chapters for a series via the JSON chapters API.
   *
   * @param mangaId - MangaKakalot manga id.
   * @param options - Optional `language` filter (MangaKakalot is English-only;
   *   any non-`en` requested language returns an empty set).
   * @returns Promise of `{ data: SourceChapter[]; total }`. Chapter ids are
   *   encoded as `{mangaId}/{chapter_slug}` so {@link getChapterPages} can fetch them.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network/JSON failure.
   *
   * @example
   * ```ts
   * const { data } = await source.getMangaChapters('naruto_db9999')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    if (options.language && !matchesEnglish(options.language)) {
      return { data: [], total: 0 }
    }

    const url = `${this.baseUrl}/api/manga/${mangaId.replace(/^\//, '')}/chapters?limit=9999999999999`
    const payload = await this.fetchJson<MangaKakalotChaptersResponse>(url)

    const rawChapters = payload?.data?.chapters
    if (!Array.isArray(rawChapters)) {
      return { data: [], total: 0 }
    }

    const data: SourceChapter[] = rawChapters
      .filter((ch): ch is MangaKakalotApiChapter => Boolean(ch.chapter_slug))
      .map((ch) => {
        const num = typeof ch.chapter_num === 'number' ? ch.chapter_num : Number.parseFloat(ch.chapter_num)
        return {
          id: `${mangaId}/${ch.chapter_slug}`,
          title: ch.chapter_name || `Chapter ${ch.chapter_num}`,
          chapterNumber: Number.isFinite(num) ? num : 0,
          language: 'en',
          pagesCount: 0,
          isUnavailable: false,
          scanlatorId: 'mangakakalot',
          volume: null,
          externalUrl: null,
        }
      })

    return { data, total: data.length }
  }

  /**
   * Fetch the ordered image URLs for one chapter (HTML scrape).
   *
   * @param chapterId - Chapter identifier in `{mangaId}/{chapter_slug}` form
   *   (as returned by {@link getMangaChapters}), or a bare path under `/manga/`.
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure.
   *
   * @example
   * ```ts
   * const pages = await source.getChapterPages('naruto_db9999/chapter-1')
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const html = await this.fetchHtml(`${this.baseUrl}/manga/${chapterId.replace(/^\//, '')}`)
    const $ = load(html)

    const pages: SourceChapterPage[] = []
    $('.container-chapter-reader > img').each((_, el) => {
      const src = $(el).attr('src')
      if (!src) return
      pages.push({ url: this.absolutize(src) })
    })

    return pages
  }

  /**
   * Fetch a URL as HTML text with browser headers + Cloudflare retry.
   *
   * @param url - Absolute URL to fetch.
   * @returns Promise of the HTML body string.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on 429.
   */
  private async fetchHtml(url: string): Promise<string> {
    const response = await this.requestWithRetry(url, {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
    })
    return response.text()
  }

  /**
   * Fetch a URL and parse the response as JSON.
   *
   * @param url - Absolute URL to fetch.
   * @returns Promise of the parsed JSON body.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network/non-2xx, 'PARSE_ERROR' on bad JSON.
   */
  private async fetchJson<T>(url: string): Promise<T> {
    const response = await this.requestWithRetry(url, {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
    })
    try {
      return (await response.json()) as T
    } catch (err) {
      throw new SourceError('MangaKakalot returned non-JSON body', 'PARSE_ERROR', err)
    }
  }

  /**
   * Issue a GET with browser headers, retrying once on Cloudflare-style challenge
   * statuses (403/503). Cloudflare sometimes serves an interstitial on the first
   * hit; the retry usually clears it because the challenge sets a cookie that
   * `fetch` carries via its default cookie store when the same origin repeats.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on failure, 'RATE_LIMITED' on 429.
   */
  private async requestWithRetry(url: string, acceptHeaders: Record<string, string>): Promise<Response> {
    const baseHeaders: Record<string, string> = {
      'User-Agent': this.userAgent,
      'Accept-Language': 'en-GB,en;q=0.9,en-US;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'keep-alive',
      'Cache-Control': 'max-age=0',
      Referer: this.baseUrl,
      'Sec-Fetch-Site': 'same-origin',
      ...acceptHeaders,
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response
      try {
        response = await this.fetchFn(url, {
          headers: baseHeaders,
          signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
        })
      } catch (err) {
        throw new SourceError(
          `MangaKakalot network error: ${err instanceof Error ? err.message : String(err)}`,
          'UPSTREAM_ERROR',
          err,
        )
      }

      if (response.status === 429) {
        throw new SourceError('MangaKakalot rate limited (429)', 'RATE_LIMITED')
      }

      // Cloudflare interstitial — retry once.
      if (isCloudflareChallenge(response.status) && attempt === 0) {
        continue
      }

      if (!response.ok) {
        throw new SourceError(
          `MangaKakalot HTTP ${response.status} ${response.statusText}`,
          'UPSTREAM_ERROR',
        )
      }

      return response
    }

    throw new SourceError('MangaKakalot: Cloudflare challenge persisted after retry', 'UPSTREAM_ERROR')
  }

  /** Resolve a possibly-relative URL against the site base URL. */
  private absolutize(href: string): string {
    if (/^https?:\/\//i.test(href)) return href
    if (href.startsWith('//')) return `https:${href}`
    return `${this.baseUrl}/${href.replace(/^\//, '')}`
  }
}

/** True for statuses Cloudflare uses for its browser challenge interstitial. */
function isCloudflareChallenge(status: number): boolean {
  return status === 403 || status === 503
}

/** Extract the last non-empty path segment from a URL or path string. */
function lastPathSegment(href: string): string {
  const parts = href.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

/**
 * Map a MangaKakalot status label to the local {@link MangaStatus} enum.
 *
 * @param status - Raw status text (e.g. `"Ongoing"`, `"Completed"`).
 * @returns The matching MangaStatus, or `Ongoing` as a safe default.
 */
function mapMangaKakalotStatus(status: string): MangaStatus {
  switch (status.toLowerCase().trim()) {
    case 'completed': return MangaStatus.Completed
    case 'ongoing': return MangaStatus.Ongoing
    case 'hiatus': return MangaStatus.Hiatus
    case 'dropped':
    case 'cancelled':
    case 'canceled':
      return MangaStatus.Cancelled
    default: return MangaStatus.Ongoing
  }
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
