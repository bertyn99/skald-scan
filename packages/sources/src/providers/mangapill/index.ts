// MangaPill (mangapill.com) source adapter.
//
// MangaPill is a server-rendered HTML site: there is no public JSON API, so
// every method in this adapter fetches an HTML page and scrapes it with
// the thin `node-html-parser` wrapper (`../../html`). Selectors below were
// re-derived from the current site markup (see the reference impl in
// `packages/tmp/consumet.ts` for the original patterns).
//
// All HTTP goes through the shared `HttpClient` (constructor-injectable for tests).

import { absolutize, load, wrap } from '../../html'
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

/** MangaPill base URL. */
const MANGAPILL_BASE_URL = 'https://mangapill.com'

/**
 * Build a MangaPill path where each segment is encoded but `/` separators are kept.
 * Encoding the slash (`%2F`) breaks chapter and manga routes on the live site.
 */
function buildMangaPillPath(...segments: string[]): string {
  return segments
    .map(segment => segment.split('/').map(part => encodeURIComponent(part)).join('/'))
    .join('/')
}

/** Options accepted by the MangaPill source constructor. */
export interface MangaPillSourceOptions {
  /** Override the base URL (default `https://mangapill.com`). */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

/**
 * Map a MangaPill status string to the local enum.
 *
 * MangaPill prints status text like `Releasing` / `Completed` / `Discontinued`
 * / `Hiatus`. We default to Ongoing for anything we don't recognise.
 */
function mapMangaPillStatus(raw: string | null | undefined): MangaStatus {
  if (!raw) return MangaStatus.Ongoing
  const s = raw.trim().toLowerCase()
  if (s.startsWith('complet')) return MangaStatus.Completed
  if (s.startsWith('discont') || s.startsWith('cancel')) return MangaStatus.Cancelled
  if (s.startsWith('hiatus') || s.startsWith('paused')) return MangaStatus.Hiatus
  return MangaStatus.Ongoing
}

/** Build the per-language translations map. MangaPill is English-only. */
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
 * MangaPill manga source.
 *
 * Scrapes `mangapill.com` for search, manga detail, chapter listings, and
 * chapter pages. All four `MangaSource` methods are implemented, making this a
 * `FULL` priority source. The site does not expose author / artist metadata,
 * so those fields are reported as `null`.
 *
 * @example
 * ```ts
 * const pill = new MangaPillSource()
 * const { data } = await pill.searchManga('one piece')
 * const manga = await pill.getManga(data[0].id)
 * const chapters = await pill.getMangaChapters(manga.id)
 * const pages = await pill.getChapterPages(chapters.data[0].id)
 * ```
 */
export class MangaPillSource implements MangaSource {
  readonly id = 'mangapill'
  readonly name = 'MangaPill'

  private readonly baseUrl: string
  private readonly client: HttpClient

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: MangaPillSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? MANGAPILL_BASE_URL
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
   * Search MangaPill's catalogue.
   *
   * GETs `${baseUrl}/search?q=<query>` and reads each result card. MangaPill
   * does not support server-side limit/offset, so `options.limit` and
   * `options.offset` are applied client-side by slicing the parsed list.
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset }`. `contentRating` is ignored
   *   (MangaPill does not expose a content-rating filter).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is
   *   the number of result cards on the page (pre-slice).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the page has no result
   *   container (usually means the markup changed).
   *
   * @example
   * ```ts
   * const { data } = await pill.searchManga('chainsaw man', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const url = `${this.baseUrl}/search?q=${encodeURIComponent(query)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const cards = $.find('div.container div.my-3.justify-end > div').toArray()

    const all: SourceSearchResult[] = []
    for (const el of cards) {
      const $card = wrap(el)
      const href = $card.find('a').first().attr('href') ?? ''
      const id = href.split('/manga/')[1]
      if (!id) continue

      const title = $card.find('div > a > div').first().text().trim()
      const img = $card.find('a img').first().attr('data-src')
        ?? $card.find('a img').first().attr('src')
        ?? null
      const coverUrl = img ? absolutize(this.baseUrl, img) : null

      all.push({
        id,
        title: title || id,
        description: null,
        coverUrl,
        status: null,
        tags: [],
      })
    }

    const offset = Math.max(0, options.offset ?? 0)
    const limit = options.limit && options.limit > 0 ? options.limit : all.length
    const sliced = all.slice(offset, offset + limit)

    return { data: finalizeSearchResults(sliced), total: all.length }
  }

  /**
   * Scrape the manga detail page for one MangaPill title.
   *
   * GETs `${baseUrl}/manga/<id>` and extracts title, description, genres,
   * status, and cover image. MangaPill does not expose author / artist on the
   * detail page, so those fields are `null`.
   *
   * @param mangaId - MangaPill manga id (the trailing slug of the URL).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the page has no `<h1>` title
   *   (the canonical "this manga doesn't exist" signal), 'UPSTREAM_ERROR' on
   *   network failure / non-2xx, 'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const manga = await pill.getManga('one-piece-44')
   * console.log(manga.title, manga.tags)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const url = `${this.baseUrl}/manga/${buildMangaPillPath(mangaId)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const title = $.find('div.container div.my-3 div.flex-col div.mb-3 h1').first().text().trim()
    if (!title) {
      throw new SourceError(
        `MangaPill: manga ${mangaId} not found (no <h1> on page)`,
        'NOT_FOUND',
      )
    }

    const descriptionRaw = $.find('div.container div.my-3 div.flex-col p.text--secondary')
      .first()
      .text()
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .join(' ')
    const description = descriptionRaw.length > 0 ? descriptionRaw : null

    // Status lives in a label/value block; we scan the meta block for a cell
    // whose label contains "Status" and read the trailing value.
    let status: MangaStatus = MangaStatus.Ongoing
    $.find('div.container div.my-3 div.flex-col div.gap-3.mb-3 div').each((_i, el) => {
      const text = wrap(el).text()
      if (text.includes('Status')) {
        const value = text.split('Status')[1] ?? ''
        status = mapMangaPillStatus(value.trim())
      }
    })

    const genres: string[] = []
    $.find('div.container div.my-3 div.flex-col div.mb-3')
      .filter(el => wrap(el).text().includes('Genres'))
      .first()
      .find('a')
      .each((_i, el) => {
        const t = wrap(el).text().trim()
        if (t) genres.push(t)
      })

    const img = $.find('div.container div.my-3 img').first().attr('data-src')
      ?? $.find('div.container div.my-3 img').first().attr('src')
      ?? null
    const coverUrl = img ? absolutize(this.baseUrl, img) : null

    // Alt titles: MangaPill sometimes lists them under a sub-heading; collect
    // them defensively without failing the whole parse if absent.
    const altTitles: string[] = []
    $.find('div.container div.my-3 div.flex-col')
      .find('div')
      .contains('Alternative')
      .each((_i, el) => {
        const t = wrap(el).text().split('Alternative')[1]?.trim()
        if (t) altTitles.push(...t.split(',').map(s => s.trim()).filter(Boolean))
      })

    return {
      id: mangaId,
      title,
      description,
      status,
      tags: genres,
      author: null,
      artist: null,
      coverUrl,
      translations: buildTranslations(title, description, altTitles, genres),
    }
  }

  /**
   * List chapters for a MangaPill manga.
   *
   * GETs `${baseUrl}/manga/<id>` (same page as `getManga`) and reads chapter
   * anchors from the `#chapters` block. MangaPill's chapter list is fully
   * server-rendered — no paging — so this is a single request.
   *
   * @param mangaId - MangaPill manga id.
   * @param options - Reserved. MangaPill is single-language (English) so the
   *   `language` filter is applied client-side by comparing against `'en'`.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const { data } = await pill.getMangaChapters('one-piece-44')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const url = `${this.baseUrl}/manga/${mangaId}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const langs = normalizeLanguages(options.language)
    const filterLangs = langs.size > 0

    const chapters: SourceChapter[] = []
    $.find('div.container div.border-border div#chapters div.grid-cols-1 a').each((_i, el) => {
      const $a = wrap(el)
      const href = $a.attr('href') ?? ''
      const chapterId = href.split('/chapters/')[1]
      if (!chapterId) return

      const text = $a.text().trim()
      const chapterMatch = text.match(/chapter\s*([\d.]+)/i)
      const chapterNumber = chapterMatch ? Number.parseFloat(chapterMatch[1] ?? '') : Number.NaN
      if (!Number.isFinite(chapterNumber)) return

      const language = 'en'
      if (filterLangs && !langs.has(language)) return

      chapters.push({
        id: chapterId,
        title: text || `Chapter ${chapterNumber}`,
        chapterNumber,
        language,
        pagesCount: 0, // MangaPill does not surface page counts on the list page.
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null,
      })
    })

    return { data: chapters, total: chapters.length }
  }

  /**
   * Scrape the ordered image URLs for one MangaPill chapter.
   *
   * GETs `${baseUrl}/chapters/<id>` and reads every `<chapter-page>` element,
   * extracting each page image from `picture img[data-src]`. Pages are
   * returned in DOM order, which is the reading order on MangaPill.
   *
   * @param chapterId - MangaPill chapter id (from `SourceChapter.id`).
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if no `<chapter-page>` elements
   *   are present, 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const pages = await pill.getChapterPages(chapters.data[0].id)
   * console.log(pages.length)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const url = `${this.baseUrl}/chapters/${buildMangaPillPath(chapterId)}`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const pages: SourceChapterPage[] = []
    $.find('chapter-page').each((_i, el) => {
      const $el = wrap(el)
      const img = $el.find('div picture img').first().attr('data-src')
        ?? $el.find('div picture img').first().attr('src')
        ?? null
      const resolved = img ? absolutize(this.baseUrl, img) : null
      if (resolved) pages.push({ url: resolved })
    })

    if (pages.length === 0) {
      throw new SourceError(
        `MangaPill: no pages found for chapter ${chapterId}`,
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
    const response = await this.client.request(url)
    assertOk(response, 'MangaPill', url)

    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `MangaPill: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`MangaPill: empty body from ${url}`, 'PARSE_ERROR')
    }
    return text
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
