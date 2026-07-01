// JapScan (japscan.foo) source adapter.
//
// JapScan is a French-language manga site with heavy Cloudflare protection.
// Server-to-server access to content pages is blocked by Cloudflare:
//   - GET /                       → 200 OK (homepage, not useful for data)
//   - GET /updates/               → 200 OK (recent updates — used for search)
//   - GET /mangas/                → 403 CF-blocked (catalogue)
//   - GET /lecture-en-ligne/<slug>/         → 403 CF-blocked (manga detail)
//   - GET /lecture-en-ligne/<slug>/<ch>/    → 403 CF-blocked (reader)
//
// As a result, only `searchManga` works in practice (it scrapes `/updates/`).
// The other three methods (`getManga`, `getMangaChapters`, `getChapterPages`)
// are implemented for completeness and will throw `SourceError('UPSTREAM_ERROR')`
// when Cloudflare returns 403. This mirrors how MangaKakalot is handled: the
// adapter is registered and ready, but degraded until a CF bypass is available.
//
// All HTTP goes through the shared `HttpClient` (constructor-injectable for tests).
// HTML is parsed with the thin `node-html-parser` wrapper (`../../html`).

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

/** JapScan base URL. The domain rotates periodically; override via constructor. */
const JAPSCAN_BASE_URL = 'https://www.japscan.foo'

/** JapScan content language. All titles/descriptions are French. */
const JAPSCAN_LANGUAGE = 'fr'

/** Default timeout — longer than other providers because CF challenges are slow. */
const JAPSCAN_DEFAULT_TIMEOUT_MS = 30_000

/** Options accepted by the JapScan source constructor. */
export interface JapScanSourceOptions {
  /** Override the base URL (default `https://www.japscan.foo`). */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 30000 (extended due to Cloudflare challenges). */
  timeoutMs?: number
}

/**
 * Map a JapScan status string to the local enum.
 *
 * JapScan prints status text in French like `En cours`, `Terminé`, `En pause`,
 * `Abandonné`. We default to Ongoing for anything we don't recognise.
 */
function mapJapScanStatus(raw: string | null | undefined): MangaStatus {
  if (!raw) return MangaStatus.Ongoing
  const s = raw.trim().toLowerCase()
  if (s.startsWith('cours') || s.includes('en cours')) return MangaStatus.Ongoing
  if (s.startsWith('termin')) return MangaStatus.Completed
  if (s.startsWith('pause') || s.startsWith('hiatus')) return MangaStatus.Hiatus
  if (s.startsWith('abandon') || s.startsWith('cancel')) return MangaStatus.Cancelled
  return MangaStatus.Ongoing
}

/** Build the per-language translations map. JapScan is French-only. */
function buildTranslations(
  title: string,
  description: string | null,
  altTitles: string[],
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (title) titles[JAPSCAN_LANGUAGE] = title

  const descriptions: Record<string, string> = {}
  if (description) descriptions[JAPSCAN_LANGUAGE] = description

  const altTitlesMap: Record<string, string[]> = {}
  if (altTitles.length > 0) altTitlesMap[JAPSCAN_LANGUAGE] = altTitles

  const tagsMap: Record<string, string[]> = {}
  if (tags.length > 0) tagsMap[JAPSCAN_LANGUAGE] = tags

  return { titles, descriptions, altTitles: altTitlesMap, tags: tagsMap }
}

/**
 * JapScan manga source.
 *
 * ⚠️ **Cloudflare limitation (critical):** JapScan is protected by Cloudflare
 * and blocks server-to-server requests on most content pages:
 *
 * | Endpoint | Status | Usable? |
 * | --- | --- | --- |
 * | `/updates/` (latest updates) | 200 OK | ✅ search only |
 * | `/mangas/` (catalogue) | 403 CF-blocked | ❌ |
 * | `/lecture-en-ligne/<slug>/` (manga detail) | 403 CF-blocked | ❌ |
 * | `/lecture-en-ligne/<slug>/<chapter>/` (reader) | 403 CF-blocked | ❌ |
 *
 * Consequently:
 * - `searchManga` works but **only returns recently updated titles** (the
 *   `/updates/` page). Full-catalogue search via `/mangas/` is blocked.
 * - `getManga`, `getMangaChapters`, and `getChapterPages` are implemented but
 *   will throw `SourceError('UPSTREAM_ERROR')` with a Cloudflare message on 403.
 *
 * This mirrors how `MangaKakalotSource` is handled: the adapter is registered
 * and ready, but functionally degraded until a CF bypass is available.
 *
 * @example
 * ```ts
 * const jap = new JapScanSource()
 * const { data } = await jap.searchManga('one piece')
 * // data contains only recently-updated titles matching the query
 * ```
 */
export class JapScanSource implements MangaSource {
  readonly id = 'japscan'
  readonly name = 'JapScan'

  private readonly baseUrl: string
  private readonly client: HttpClient

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: JapScanSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? JAPSCAN_BASE_URL
    this.client = new HttpClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? JAPSCAN_DEFAULT_TIMEOUT_MS,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr,fr-FR;q=0.9,en;q=0.5',
        'User-Agent': SKALD_USER_AGENT,
        Referer: this.baseUrl,
      },
    })
  }

  /**
   * Search JapScan's recently-updated titles.
   *
   * GETs `${baseUrl}/updates/` (the only CF-passing listing page) and reads
   * each manga entry. JapScan does not expose a server-side search endpoint we
   * can reach (the catalogue at `/mangas/` is CF-blocked), so we scrape the
   * updates feed and filter client-side by title.
   *
   * **Limitation:** search only returns titles that appear on the `/updates/`
   * page (recently updated manga). For full-catalogue search, the `/mangas/`
   * page would be required, but it is blocked by Cloudflare (403).
   *
   * `options.limit` and `options.offset` are applied client-side by slicing
   * the parsed list.
   *
   * @param query - Title to search for (case-insensitive substring match).
   * @param options - Optional `{ limit, offset }`. `contentRating` is ignored
   *   (JapScan does not expose a content-rating filter on the updates page).
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is
   *   the number of matching entries on the page (pre-slice).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx
   *   (including Cloudflare 403), 'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR'
   *   if the page has no updates container (usually means markup changed).
   *
   * @example
   * ```ts
   * const jap = new JapScanSource()
   * const { data } = await jap.searchManga('naruto', { limit: 10 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const url = `${this.baseUrl}/updates/`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    // JapScan's updates page lists entries with links to /lecture-en-ligne/<slug>/.
    // Collect each anchor and de-duplicate by manga slug, then filter by query.
    const seen = new Set<string>()
    const all: SourceSearchResult[] = []
    const needle = query.trim().toLowerCase()

    $.find('a[href*="/lecture-en-ligne/"]').each((_i, el) => {
      const $a = wrap(el)
      const href = $a.attr('href') ?? ''
      // href looks like /lecture-en-ligne/<slug>/  or  /lecture-en-ligne/<slug>/<chapter>/
      const slug = extractMangaSlug(href)
      if (!slug || seen.has(slug)) return
      seen.add(slug)

      const title = $a.text().trim()
      if (!title) return
      if (needle && !title.toLowerCase().includes(needle)) return

      all.push({
        id: slug,
        title,
        description: null,
        coverUrl: null,
        status: null,
        tags: [],
      })
    })

    const offset = Math.max(0, options.offset ?? 0)
    const limit = options.limit && options.limit > 0 ? options.limit : all.length
    const sliced = all.slice(offset, offset + limit)

    return { data: finalizeSearchResults(sliced, JAPSCAN_LANGUAGE), total: all.length }
  }

  /**
   * Fetch the manga detail page for one JapScan title.
   *
   * GETs `${baseUrl}/lecture-en-ligne/<mangaId>/` and extracts title,
   * description, genres, status, and cover image.
   *
   * ⚠️ **Cloudflare:** this endpoint is CF-blocked (403) for server-to-server
   * requests. The method is implemented for completeness; on 403 it throws
   * `SourceError('UPSTREAM_ERROR')` with a message naming Cloudflare.
   *
   * @param mangaId - JapScan manga id (the slug from the URL, e.g.
   *   `lecture-en-ligne/one-piece` → `one-piece`).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx
   *   (including Cloudflare 403), 'NOT_FOUND' if the page has no `<h1>` title,
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const manga = await jap.getManga('one-piece')
   * console.log(manga.title, manga.tags)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const url = `${this.baseUrl}/lecture-en-ligne/${encodeURIComponent(mangaId)}/`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const title = $.find('h1').first().text().trim()
    if (!title) {
      throw new SourceError(
        `JapScan: manga ${mangaId} not found (no <h1> on page)`,
        'NOT_FOUND',
      )
    }

    const descriptionRaw = $.find('p')
      .filter(el => wrap(el).text().length > 0)
      .first()
      .text()
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .join(' ')
    const description = descriptionRaw.length > 0 ? descriptionRaw : null

    // Status lives in a meta block; scan labels for one containing "Statut".
    let status: MangaStatus = MangaStatus.Ongoing
    $.find('div, span, p').each((_i, el) => {
      const $el = wrap(el)
      const text = $el.text()
      if (text.includes('Statut') || text.includes('Status')) {
        const value = text.split(/Statut|Status/)[1] ?? ''
        status = mapJapScanStatus(value.trim())
      }
    })

    const genres: string[] = []
    $.find('a[href*="/mangas/"], a[href*="/genre/"]').each((_i, el) => {
      const t = wrap(el).text().trim()
      if (t && !genres.includes(t)) genres.push(t)
    })

    const img = $.find('img').first().attr('data-src')
      ?? $.find('img').first().attr('src')
      ?? null
    const coverUrl = img ? absolutize(this.baseUrl, img) : null

    // Alt titles: JapScan sometimes lists them under a "Titres alternatifs" block.
    const altTitles: string[] = []
    $.find('div, span, p')
      .filter(el => wrap(el).text().toLowerCase().includes('alternatif'))
      .each((_i, el) => {
        const t = wrap(el).text().split(/alternatif/i)[1]?.trim()
        if (t) {
          altTitles.push(...t.split(/[,\n]/).map(s => s.trim()).filter(Boolean))
        }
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
   * List chapters for a JapScan manga.
   *
   * GETs `${baseUrl}/lecture-en-ligne/<mangaId>/` (same page as `getManga`)
   * and reads chapter anchors from the chapter listing.
   *
   * ⚠️ **Cloudflare:** this endpoint is CF-blocked (403) for server-to-server
   * requests. The method is implemented for completeness; on 403 it throws
   * `SourceError('UPSTREAM_ERROR')` with a message naming Cloudflare.
   *
   * @param mangaId - JapScan manga id (the slug).
   * @param options - Reserved. JapScan is single-language (French) so the
   *   `language` filter is applied client-side by comparing against `'fr'`.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx
   *   (including Cloudflare 403), 'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const { data } = await jap.getMangaChapters('one-piece')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const url = `${this.baseUrl}/lecture-en-ligne/${encodeURIComponent(mangaId)}/`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const langs = normalizeLanguages(options.language)
    const filterLangs = langs.size > 0

    const chapters: SourceChapter[] = []
    $.find('a[href*="/lecture-en-ligne/"]').each((_i, el) => {
      const $a = wrap(el)
      const href = $a.attr('href') ?? ''
      // Chapter href looks like /lecture-en-ligne/<manga>/<chapter>/
      const chapterId = extractChapterId(href, mangaId)
      if (!chapterId) return

      const text = $a.text().trim()
      const chapterMatch = text.match(/(?:chapitre|chapter)\s*([\d.]+)/i)
        ?? text.match(/([\d.]+)/)
      const chapterNumber = chapterMatch ? Number.parseFloat(chapterMatch[1] ?? '') : Number.NaN
      if (!Number.isFinite(chapterNumber)) return

      const language = JAPSCAN_LANGUAGE
      if (filterLangs && !langs.has(language)) return

      chapters.push({
        id: chapterId,
        title: text || `Chapitre ${chapterNumber}`,
        chapterNumber,
        language,
        pagesCount: 0, // JapScan does not surface page counts on the list page.
        isUnavailable: false,
        scanlatorId: null,
        volume: null,
        externalUrl: null,
      })
    })

    return { data: chapters, total: chapters.length }
  }

  /**
   * Scrape the ordered image URLs for one JapScan chapter.
   *
   * GETs `${baseUrl}/lecture-en-ligne/<slug>/<chapter>/` and reads image
   * URLs from the page.
   *
   * ⚠️ **Cloudflare + JS loader:** this endpoint is CF-blocked (403) for
   * server-to-server requests AND JapScan loads page images dynamically via
   * JavaScript. Even with a CF bypass, extracting pages would require
   * interpreting the JS bundle. The method is implemented for completeness;
   * on 403 it throws `SourceError('UPSTREAM_ERROR')` naming Cloudflare.
   *
   * @param chapterId - JapScan chapter id. Accepts either a bare chapter slug
   *   (`volume-12/100`) or the full path segment (`<mangaId>/<chapter>`).
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if no page images are present,
   *   'UPSTREAM_ERROR' on network failure / non-2xx (including Cloudflare 403),
   *   'PARSE_ERROR' on unreadable body.
   *
   * @example
   * ```ts
   * const pages = await jap.getChapterPages(chapters.data[0].id)
   * console.log(pages.length)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    // chapterId may be either "<mangaId>/<chapter>" or just "<chapter>".
    // JapScan reader URL is /lecture-en-ligne/<mangaId>/<chapter>/.
    const path = chapterId.includes('/')
      ? `lecture-en-ligne/${chapterId}`
      : `lecture-en-ligne/${chapterId}`
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}/`
    const html = await this.fetchHtml(url)
    const $ = load(html)

    const pages: SourceChapterPage[] = []
    $.find('img').each((_i, el) => {
      const $el = wrap(el)
      const src = $el.attr('data-src') ?? $el.attr('data-original') ?? $el.attr('src')
      if (!src) return
      // Skip tiny UI icons / logos.
      if (/logo|icon|avatar|sprite/i.test(src)) return
      const resolved = absolutize(this.baseUrl, src)
      pages.push({ url: resolved })
    })

    if (pages.length === 0) {
      throw new SourceError(
        `JapScan: no pages found for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return pages
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * GET a URL and return the response body as HTML text.
   *
   * Maps HTTP 403 to a Cloudflare-specific `UPSTREAM_ERROR` message (JapScan
   * serves CF challenges on content pages).
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx
   *   (including Cloudflare 403), 'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR'
   *   on unreadable body.
   */
  private async fetchHtml(url: string): Promise<string> {
    const response = await this.client.request(url)

    // JapScan content pages return 403 under Cloudflare. Give a clearer message.
    if (response.status === 403) {
      throw new SourceError(
        `JapScan: content blocked by Cloudflare (403). Server-side access to ${url} is restricted.`,
        'UPSTREAM_ERROR',
      )
    }

    assertOk(response, 'JapScan', url)

    let text: string
    try {
      text = await response.text()
    } catch (err) {
      throw new SourceError(
        `JapScan: failed to read body from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
    if (text.length === 0) {
      throw new SourceError(`JapScan: empty body from ${url}`, 'PARSE_ERROR')
    }
    return text
  }
}

/**
 * Extract the manga slug from a JapScan URL path.
 *
 * Accepts `/lecture-en-ligne/<slug>/` and `/lecture-en-ligne/<slug>/<chapter>/`
 * and returns `<slug>`. Returns `null` for unrelated paths.
 */
function extractMangaSlug(href: string): string | null {
  const match = href.match(/\/lecture-en-ligne\/([^/]+)/i)
  return match ? (match[1] ?? null) : null
}

/**
 * Extract the chapter id from a JapScan chapter URL for a given manga.
 *
 * Accepts `/lecture-en-ligne/<mangaId>/<chapter>/` and returns `<chapter>`.
 * Returns `null` if the path is not a chapter link for `mangaId`.
 */
function extractChapterId(href: string, mangaId: string): string | null {
  const match = href.match(new RegExp(`/lecture-en-ligne/${escapeRegex(mangaId)}/([^/?#]+)/`, 'i'))
  return match ? (match[1] ?? null) : null
}

/** Escape a string for safe interpolation into a RegExp. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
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
