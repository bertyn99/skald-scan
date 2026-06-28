// MangaReader (mangareader.to) source adapter.
//
// MangaReader is a server-rendered HTML site with one AJAX-only escape hatch:
// chapter pages are loaded by a JSON-shaped AJAX endpoint keyed off a
// `data-reading-id` on the reader page. Every other method is plain HTML
// scraping via `cheerio/slim`.
//
// Selectors were re-derived from the current site markup (the reference impl
// in `packages/tmp/consumet.ts` is the original source) and the adapter
// shares the same network / error-handling skeleton as the other scrapers in
// this package.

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

/** MangaReader base URL. */
const MANGAREADER_BASE_URL = 'https://mangareader.to'

/** Default request timeout (ms). MangaReader is often slow, so 45s. */
const DEFAULT_TIMEOUT_MS = 45_000

/** Options accepted by the MangaReader source constructor. */
export interface MangaReaderSourceOptions {
  /** Override the base URL (default `https://mangareader.to`). */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

/**
 * Map a MangaReader status string to the local enum.
 *
 * MangaReader prints status like `Ongoing` / `Completed` / `Hiatus` /
 * `Cancelled` / `Discontinued`. Unknown values default to Ongoing.
 */
function mapMangaReaderStatus(raw: string | null | undefined): MangaStatus {
  if (!raw) return MangaStatus.Ongoing
  const s = raw.trim().toLowerCase()
  if (s.startsWith('complet') || s === 'finished') return MangaStatus.Completed
  if (s.startsWith('cancel') || s.startsWith('discont')) return MangaStatus.Cancelled
  if (s.startsWith('hiatus') || s.startsWith('paused')) return MangaStatus.Hiatus
  return MangaStatus.Ongoing
}

/** Resolve a possibly-relative URL against the MangaReader base. */
function resolveUrl(base: string, href: string | null | undefined): string | null {
  if (!href) return null
  try {
    return new URL(href, base).toString()
  } catch {
    return null
  }
}

/** Decode HTML entity-encoded ampersands (`&amp;` → `&`). */
function decodeAmp(url: string): string {
  return url.replace(/&amp;/g, '&')
}

/** Build the per-language translations map. MangaReader is English-only. */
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
 * MangaReader manga source.
 *
 * Scrapes `mangareader.to` for search, manga detail, chapter listings, and
 * chapter pages. All four `MangaSource` methods are implemented, making this
 * a `FULL` priority source. The site does not consistently surface author /
 * artist metadata, so those fields are reported as `null`.
 *
 * @example
 * ```ts
 * const reader = new MangaReaderSource()
 * const { data } = await reader.searchManga('one piece')
 * const manga = await reader.getManga(data[0].id)
 * const chapters = await reader.getMangaChapters(manga.id)
 * const pages = await reader.getChapterPages(chapters.data[0].id)
 * ```
 */
export class MangaReaderSource implements MangaSource {
  readonly id = 'mangareader'
  readonly name = 'MangaReader'

  private readonly baseUrl: string
  private readonly fetchFn: typeof fetch
  private readonly timeoutMs: number

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: MangaReaderSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? MANGAREADER_BASE_URL
    this.fetchFn = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  /**
   * Search MangaReader's catalogue.
   *
   * GETs `${baseUrl}/search?keyword=<query>` and reads each result card.
   * MangaReader does not support server-side limit/offset, so `options.limit`
   * and `options.offset` are applied client-side by slicing the parsed list.
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset }`. `contentRating` is ignored
   *   (MangaReader does not expose a content-rating filter).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is
   *   the number of result cards on the page (pre-slice).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the page has no result
   *   container.
   *
   * @example
   * ```ts
   * const { data } = await reader.searchManga('jujutsu kaisen', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const url = `${this.baseUrl}/search?keyword=${encodeURIComponent(query)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const all: SourceSearchResult[] = []
    $('div.manga_list-sbs div.mls-wrap div.item').each((_i, el) => {
      const $card = $(el)
      const posterHref = $card.find('a.manga-poster').first().attr('href') ?? ''
      const id = posterHref.split('/').filter(Boolean)[0]
      if (!id) return

      const title = $card.find('div.manga-detail h3.manga-name a').first().text().trim()
      const img = $card.find('a.manga-poster img').first().attr('src')
        ?? $card.find('a.manga-poster img').first().attr('data-src')
        ?? null
      const coverUrl = resolveUrl(this.baseUrl, img)

      const tags: string[] = []
      $card.find('div.manga-detail div.fd-infor span > a').each((_j, g) => {
        const t = $(g).text().trim()
        if (t) tags.push(t)
      })

      all.push({
        id,
        title: title || id,
        description: null,
        coverUrl,
        status: null,
        tags,
      })
    })

    const offset = Math.max(0, options.offset ?? 0)
    const limit = options.limit && options.limit > 0 ? options.limit : all.length
    const sliced = all.slice(offset, offset + limit)

    return { data: sliced, total: all.length }
  }

  /**
   * Scrape the manga detail page for one MangaReader title.
   *
   * GETs `${baseUrl}/<mangaId>` and extracts title, description, cover image,
   * genres, and status. MangaReader does not surface author / artist on the
   * detail page, so those fields are `null`.
   *
   * @param mangaId - MangaReader manga id (URL slug).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the page has no `<h2.manga-name>`
   *   (the canonical "this manga doesn't exist" signal), 'UPSTREAM_ERROR' on
   *   network failure / non-2xx, 'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const manga = await reader.getManga('one-piece-44')
   * console.log(manga.title, manga.tags)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const url = `${this.baseUrl}/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const container = $('div.container').first()
    const title = container.find('div.anisc-detail h2.manga-name').first().text().trim()
    if (!title) {
      throw new SourceError(
        `MangaReader: manga ${mangaId} not found (no h2.manga-name)`,
        'NOT_FOUND',
      )
    }

    const img = container.find('img.manga-poster-img').first().attr('src')
      ?? container.find('img.manga-poster-img').first().attr('data-src')
      ?? null
    const coverUrl = resolveUrl(this.baseUrl, img)

    const descriptionRaw = $('div.modal-body div.description-modal').first().text()
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .join(' ')
    const description = descriptionRaw.length > 0 ? descriptionRaw : null

    const tags: string[] = []
    container.find('div.sort-desc div.genres a').each((_i, g) => {
      const t = $(g).text().trim()
      if (t) tags.push(t)
    })

    let status: MangaStatus = MangaStatus.Ongoing
    // Status lives in a labelled meta cell on MangaReader detail pages.
    container.find('div.sort-desc div.anisc-info div.item').each((_i, el) => {
      const $item = $(el)
      const label = $item.find('span.item-head').first().text().trim().toLowerCase()
      if (label === 'status') {
        status = mapMangaReaderStatus($item.find('span.name').first().text())
      }
    })

    // Alt titles: defensively scrape from the detail page; MangaReader
    // sometimes lists them under "Alternative" but the block is optional.
    const altTitles: string[] = []
    container.find('div:contains("Alternative")').each((_i, el) => {
      const t = $(el).text().split('Alternative')[1]?.trim()
      if (t) altTitles.push(...t.split(',').map(s => s.trim()).filter(Boolean))
    })

    return {
      id: mangaId,
      title,
      description,
      status,
      tags,
      author: null,
      artist: null,
      coverUrl,
      translations: buildTranslations(title, description, altTitles, tags),
    }
  }

  /**
   * List chapters for a MangaReader manga.
   *
   * GETs `${baseUrl}/<mangaId>` (same page as `getManga`) and reads chapter
   * anchors from the chapters list block. MangaReader server-renders the full
   * chapter list — no paging — so this is a single request.
   *
   * @param mangaId - MangaReader manga id.
   * @param options - Reserved. MangaReader is single-language (English) so
   *   the `language` filter is applied client-side by comparing against `'en'`.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const { data } = await reader.getMangaChapters('one-piece-44')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const url = `${this.baseUrl}/${encodeURIComponent(mangaId)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const langs = normalizeLanguages(options.language)
    const filterLangs = langs.size > 0

    const chapters: SourceChapter[] = []
    $('div.container div.chapters-list-ul ul li').each((_i, el) => {
      const $li = $(el)
      const $a = $li.find('a').first()
      const href = $a.attr('href') ?? ''
      const chapterId = href.split('/read/')[1]
      if (!chapterId) return

      const title = ($a.attr('title') ?? '').trim()
      const nameText = $a.find('span.name').first().text()
      const chapterMatch = nameText.match(/chapter\s*([\d.]+)/i)
      const chapterNumber = chapterMatch ? Number.parseFloat(chapterMatch[1]) : Number.NaN
      if (!Number.isFinite(chapterNumber)) return

      const language = 'en'
      if (filterLangs && !langs.has(language)) return

      chapters.push({
        id: chapterId,
        title: title || `Chapter ${chapterNumber}`,
        chapterNumber,
        language,
        pagesCount: 0, // MangaReader does not surface page counts on the list page.
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null,
      })
    })

    return { data: chapters, total: chapters.length }
  }

  /**
   * Fetch the ordered image URLs for one MangaReader chapter.
   *
   * Two requests: first GET `${baseUrl}/read/<chapterId>` to read the
   * `data-reading-id` attribute off `div#wrapper`, then GET the AJAX endpoint
   * `${baseUrl}/ajax/image/list/chap/<readingId>?mode=vertical&quality=high`
   * which returns `{ html: "..." }` containing one `div.iv-card[data-url]` per
   * page. URLs in the AJAX payload are HTML-entity-encoded, so `&amp;` is
   * decoded back to `&`.
   *
   * @param chapterId - MangaReader chapter id (from `SourceChapter.id`).
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if the reader page has no
   *   `data-reading-id` or the AJAX payload contains no pages,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the
   *   AJAX payload is not the expected `{ html }` shape.
   *
   * @example
   * ```ts
   * const pages = await reader.getChapterPages(chapters.data[0].id)
   * console.log(pages[0].url)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    // 1. Resolve the numeric reading id from the chapter reader page.
    const readerUrl = `${this.baseUrl}/read/${encodeURIComponent(chapterId)}`
    const readerHtml = await this.fetchHtml(readerUrl)
    const $reader = load(readerHtml)
    const readingId = $reader('div#wrapper').first().attr('data-reading-id')
    if (!readingId) {
      throw new SourceError(
        `MangaReader: no data-reading-id on /read/${chapterId}`,
        'NOT_FOUND',
      )
    }

    // 2. Fetch the AJAX page list payload.
    const ajaxUrl = `${this.baseUrl}/ajax/image/list/chap/${encodeURIComponent(readingId)}?mode=vertical&quality=high`
    const ajaxResponse = await this.rawGet(ajaxUrl)
    let ajaxPayload: { html?: string }
    try {
      ajaxPayload = (await ajaxResponse.json()) as { html?: string }
    } catch (err) {
      throw new SourceError(
        `MangaReader: AJAX payload is not JSON for chapter ${chapterId}`,
        'PARSE_ERROR',
        err,
      )
    }

    const html = typeof ajaxPayload?.html === 'string' ? ajaxPayload.html : ''
    if (html.length === 0) {
      throw new SourceError(
        `MangaReader: empty AJAX html for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    const $pages = load(html)
    const pages: SourceChapterPage[] = []
    $pages('div#main-wrapper div.container-reader-chapter div.iv-card').each((_i, el) => {
      const raw = $pages(el).attr('data-url')
      if (!raw) return
      const url = decodeAmp(raw)
      const resolved = resolveUrl(this.baseUrl, url)
      if (resolved) pages.push({ url: resolved })
    })

    if (pages.length === 0) {
      throw new SourceError(
        `MangaReader: no pages found for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return pages
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * GET a URL and return the response body as HTML text.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on unreadable body.
   */
  private async fetchHtml(url: string): Promise<string> {
    const response = await this.rawGet(url)
    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `MangaReader: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`MangaReader: empty body from ${url}`, 'PARSE_ERROR')
    }
    return text
  }

  /**
   * Issue a GET request with the adapter's standard headers + timeout and
   * normalise non-2xx responses into `SourceError`.
   */
  private async rawGet(url: string): Promise<Response> {
    let response: Response
    try {
      response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'User-Agent': 'skald-scan/sources (+https://github.com/skald-scan)',
          Referer: this.baseUrl,
        },
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `MangaReader network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError(`MangaReader rate limited (429): ${url}`, 'RATE_LIMITED')
    }
    if (response.status === 404) {
      throw new SourceError(`MangaReader: not found (404): ${url}`, 'NOT_FOUND')
    }
    if (!response.ok) {
      throw new SourceError(
        `MangaReader HTTP ${response.status} ${response.statusText}: ${url}`,
        'UPSTREAM_ERROR',
      )
    }
    return response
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
