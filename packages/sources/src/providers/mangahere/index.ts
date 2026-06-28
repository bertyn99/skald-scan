// MangaHere source adapter.
//
// MangaHere (https://www.mangahere.cc) is a classic HTML manga catalogue. Search,
// manga detail, and chapter lists come from server-rendered pages. Chapter images
// are protected by two generations of obfuscation: newer chapters embed a packed
// `eval(function(p,a,c,k,...)` script that expands to an array of image URLs; older
// chapters require per-page `chapterfun.ashx` AJAX calls whose responses are also
// packed. This adapter handles both paths.
//
// All HTTP goes through the global `fetch` (constructor-injectable for tests).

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

/** MangaHere base URL. */
const MANGAHERE_BASE_URL = 'https://www.mangahere.cc'

/** Default request timeout (ms). */
const DEFAULT_TIMEOUT_MS = 15_000

/** Results shown on one search result page (used for offset→page mapping). */
const SEARCH_PAGE_SIZE = 30

/** Cookie required to bypass the adult content gate. */
const ADULT_COOKIE = 'isAdult=1'

/**
 * Map MangaHere's status label to the local MangaStatus enum.
 *
 * @param status - Raw status text from the detail page.
 * @returns The normalised status, defaulting to `Ongoing` when unknown.
 */
function mapMangaHereStatus(status: string | undefined | null): MangaStatus {
  switch (status?.trim().toLowerCase()) {
    case 'completed': return MangaStatus.Completed
    case 'hiatus': return MangaStatus.Hiatus
    case 'cancelled': return MangaStatus.Cancelled
    case 'ongoing':
    default:
      return MangaStatus.Ongoing
  }
}

/** Options accepted by the MangaHere source constructor. */
export interface MangaHereSourceOptions {
  /** Override the base URL (default `https://www.mangahere.cc`). Used by self-hosters / tests. */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

/**
 * MangaHere manga source.
 *
 * Implements the `MangaSource` contract against MangaHere's HTML pages.
 * Search, manga detail, chapter listing, and chapter pages are all supported,
 * making this a `FULL` priority source.
 *
 * @example
 * ```ts
 * const mangahere = new MangaHereSource()
 * const { data } = await mangahere.searchManga('one piece')
 * const manga = await mangahere.getManga(data[0].id)
 * const chapters = await mangahere.getMangaChapters(manga.id)
 * const pages = await mangahere.getChapterPages(chapters.data[0].id)
 * ```
 */
export class MangaHereSource implements MangaSource {
  readonly id = 'mangahere'
  readonly name = 'MangaHere'

  private readonly baseUrl: string
  private readonly fetchFn: typeof fetch
  private readonly timeoutMs: number

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: MangaHereSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? MANGAHERE_BASE_URL
    this.fetchFn = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  /**
   * Search MangaHere's manga catalogue.
   *
   * Scrapes `/search?title=<query>&page=<page>` and parses the result grid.
   * MangaHere controls the page size server-side; this adapter maps the standard
   * `offset` option onto page numbers (`page = floor(offset / 30) + 1`).
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset }`. `limit` is treated as a hint;
   *   the upstream page size is fixed.
   * @returns Promise of `{ data: SourceSearchResult[]; total }`. `total` is a
   *   lower-bound estimate because MangaHere does not expose a result count.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the page structure is unexpected.
   *
   * @example
   * ```ts
   * const { data } = await mangahere.searchManga('attack on titan', { offset: 30 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const offset = Math.max(0, options.offset ?? 0)
    const page = Math.floor(offset / SEARCH_PAGE_SIZE) + 1
    const url = `${this.baseUrl}/search?title=${encodeURIComponent(query)}&page=${page}`

    const $ = await this.getHtml(url)

    const items = $('div.container > div > div > ul > li')
      .toArray()
      .map((el): SourceSearchResult | null => {
        const $el = $(el)
        const link = $el.find('a').first()
        const href = link.attr('href')
        if (!href) return null

        const id = href.split('/').filter(Boolean)[1]
        if (!id) return null

        const title = $el.find('p.manga-list-4-item-title > a').text().trim()
        const coverUrl = $el.find('a > img').attr('src') ?? null
        const description = $el.find('p').last().text().trim() || null
        const statusText = $el.find('p.manga-list-4-show-tag-list-2 > a').text()

        return {
          id,
          title: title || id,
          description,
          coverUrl,
          status: mapMangaHereStatus(statusText),
          tags: [],
        }
      })
      .filter((item): item is SourceSearchResult => item != null)

    const activePager = $('div.pager-list-left > a.active')
    const nextText = activePager.next().text().trim()
    const hasNextPage = nextText === '>' || /^\d+$/.test(nextText)

    return { data: items, total: offset + items.length + (hasNextPage ? 1 : 0) }
  }

  /**
   * Fetch full metadata for one manga by its MangaHere id.
   *
   * Scrapes `/manga/<mangaId>` and extracts title, description, cover, genres,
   * status, authors, and the chapter list.
   *
   * @param mangaId - MangaHere manga slug (e.g. `one_piece`).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the detail page cannot be parsed,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' on unexpected HTML.
   *
   * @example
   * ```ts
   * const manga = await mangahere.getManga('one_piece')
   * console.log(manga.title, manga.status)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const $ = await this.getHtml(`${this.baseUrl}/manga/${encodeURIComponent(mangaId)}`)

    const title = $('span.detail-info-right-title-font').text().trim()
    const description = $('div.detail-info-right > p.fullcontent').text().trim() || null
    const coverUrl = $('div.detail-info-cover > img').attr('src') ?? null
    const statusText = $('span.detail-info-right-title-tip').text()

    const tags = $('p.detail-info-right-tag-list > a')
      .toArray()
      .map(el => $(el).attr('title')?.trim())
      .filter((tag): tag is string => Boolean(tag))

    const authors = $('p.detail-info-right-say > a')
      .toArray()
      .map(el => $(el).attr('title')?.trim())
      .filter((author): author is string => Boolean(author))

    const chapters = this.parseChapterList($, mangaId)

    return {
      id: mangaId,
      title: title || mangaId,
      description,
      status: mapMangaHereStatus(statusText),
      tags,
      author: authors[0] ?? null,
      artist: null,
      coverUrl,
      translations: buildTranslations(title, description, tags),
    }
  }

  /**
   * List chapters for a MangaHere manga.
   *
   * The chapter list is embedded on the manga detail page, so this adapter fetches
   * `/manga/<mangaId>` and parses `ul.detail-main-list > li`.
   *
   * @param mangaId - MangaHere manga slug.
   * @param _options - Unused. MangaHere serves a single language and does not
   *   support filtering unavailable chapters.
   * @returns Promise of `{ data: SourceChapter[]; total }`.
   * @throws {SourceError} code 'NOT_FOUND' if the chapter list cannot be parsed,
   *   'UPSTREAM_ERROR' on network failure / non-2xx.
   *
   * @example
   * ```ts
   * const { data } = await mangahere.getMangaChapters('one_piece')
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    _options?: SourceChapterOptions,
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const $ = await this.getHtml(`${this.baseUrl}/manga/${encodeURIComponent(mangaId)}`)
    const chapters = this.parseChapterList($, mangaId)
    return { data: chapters, total: chapters.length }
  }

  /**
   * Fetch the ordered image URLs for a single MangaHere chapter.
   *
   * The adapter first loads the chapter reader at `/manga/<chapterId>/1.html`.
   * Newer chapters expose all page URLs through one packed script; older chapters
   * require iterating `chapterfun.ashx` once per page.
   *
   * @param chapterId - MangaHere chapter slug, formatted as `<mangaId>/<chapterSlug>`.
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if the chapter is unavailable / blocked,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the image
   *   obfuscation cannot be unpacked.
   *
   * @example
   * ```ts
   * const pages = await mangahere.getChapterPages('one_piece/chapter_1')
   * console.log(pages[0].url)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const readerUrl = `${this.baseUrl}/manga/${chapterId}/1.html`
    const $ = await this.getHtml(readerUrl)
    const html = $.html()

    const blocked = $('p.detail-block-content')
      .toArray()
      .some(el => /Dear user|blocked/i.test($(el).text()))
    if (blocked) {
      throw new SourceError(
        `MangaHere chapter ${chapterId} is unavailable or blocked`,
        'NOT_FOUND',
      )
    }

    if ($('script[src*="chapter_bar"]').length > 0) {
      return this.extractPagesFromChapterBar(html, readerUrl)
    }

    return this.extractPagesFromAshx(html, readerUrl)
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /**
   * Parse the chapter list embedded in a MangaHere detail / reader page.
   *
   * @param $ - Loaded Cheerio document.
   * @param mangaId - Parent manga id (used for validation / fallback).
   * @returns Array of `SourceChapter` in page order.
   */
  private parseChapterList($: ReturnType<typeof load>, mangaId: string): SourceChapter[] {
    const chapters: SourceChapter[] = []
    const listItems = $('ul.detail-main-list > li').toArray()

    for (let i = 0; i < listItems.length; i++) {
      const $el = $(listItems[i])
      const link = $el.find('a').first()
      const href = link.attr('href')
      if (!href) continue

      // href is `/manga/<mangaId>/<chapterSlug>/1.html` → id is `<mangaId>/<chapterSlug>`.
      const suffix = href.split('/manga/')[1]
      if (!suffix) continue
      const chapterId = suffix.endsWith('/1.html')
        ? suffix.slice(0, -7)
        : suffix.replace(/\/1\.html$/, '')
      if (!chapterId || !chapterId.startsWith(mangaId + '/')) continue

      const title = $el.find('a > div > p.title3').text().trim() || null
      const chapterNumber = extractChapterNumber(title, chapterId)
      const volume = extractVolume(title)

      chapters.push({
        id: chapterId,
        title,
        chapterNumber,
        language: 'en',
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: null,
        volume,
        externalUrl: null,
      })
    }

    return chapters
  }

  /**
   * Extract image URLs from the packed `chapter_bar` script path.
   *
   * @param html - Full HTML of the reader page.
   * @param readerUrl - Reader page URL (used for Referer).
   * @returns Ordered list of chapter pages.
   * @throws {SourceError} 'PARSE_ERROR' if the packed payload cannot be unpacked.
   */
  private extractPagesFromChapterBar(html: string, readerUrl: string): SourceChapterPage[] {
    const scriptStart = html.indexOf('eval(function(p,a,c,k,e,d)')
    if (scriptStart === -1) {
      throw new SourceError('MangaHere: chapter_bar packed script not found', 'PARSE_ERROR')
    }

    const scriptEnd = html.indexOf('</script>', scriptStart)
    const packed = html.slice(scriptStart, scriptEnd === -1 ? undefined : scriptEnd)

    let unpacked: string
    try {
      unpacked = unpackPacker(packed)
    } catch (err) {
      throw new SourceError(
        'MangaHere: failed to unpack chapter_bar script',
        'PARSE_ERROR',
        err,
      )
    }

    const arrayMatch = unpacked.match(/\[['"]([^\]]+)['"]\]/)
    if (!arrayMatch) {
      throw new SourceError('MangaHere: no image array in unpacked chapter_bar script', 'PARSE_ERROR')
    }

    const urls = arrayMatch[1].split(/['"],['"]/)
    return urls.map((url): SourceChapterPage => ({
      url: url.startsWith('http') ? url : `https:${url}`,
    }))
  }

  /**
   * Extract image URLs via the per-page `chapterfun.ashx` AJAX endpoint.
   *
   * Used as a fallback when the chapter_bar script is not present.
   *
   * @param html - Full HTML of the reader page.
   * @param readerUrl - Reader page URL.
   * @returns Ordered list of chapter pages.
   * @throws {SourceError} 'PARSE_ERROR' if the page key, chapter id, or total page
   *   count cannot be determined, or if an AJAX response cannot be unpacked.
   */
  private async extractPagesFromAshx(html: string, readerUrl: string): Promise<SourceChapterPage[]> {
    const pageBase = readerUrl.slice(0, readerUrl.lastIndexOf('/'))

    const chapterIdMatch = html.match(/chapterid\s*=\s*(\d+)/)
    const chapterId = chapterIdMatch?.[1]
    if (!chapterId) {
      throw new SourceError('MangaHere: chapterid not found in reader page', 'PARSE_ERROR')
    }

    const key = this.extractAshxKey(html)

    const $ = load(html)
    const lastPageLink = $('body > div').eq(5).find('> div > span').children('a').last()
    const pageCount = Number.parseInt(lastPageLink.prev().attr('data-page') ?? '0', 10)
    if (!Number.isFinite(pageCount) || pageCount <= 0) {
      throw new SourceError('MangaHere: could not determine total page count', 'PARSE_ERROR')
    }

    const resultPages: SourceChapterPage[] = []
    let currentKey = key

    for (let i = 1; i <= pageCount; i++) {
      let imageUrl: string | null = null

      for (let attempt = 0; attempt < 3 && !imageUrl; attempt++) {
        const pageLink = `${pageBase}/chapterfun.ashx?cid=${chapterId}&page=${i}&key=${currentKey}`
        const response = await this.fetchFn(pageLink, {
          method: 'GET',
          headers: {
            Accept: '*/*',
            Referer: readerUrl,
            'X-Requested-With': 'XMLHttpRequest',
            Cookie: ADULT_COOKIE,
          },
          signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
        })

        if (!response.ok) {
          if (response.status === 429) {
            throw new SourceError(`MangaHere rate limited (429): ${pageLink}`, 'RATE_LIMITED')
          }
          throw new SourceError(
            `MangaHere HTTP ${response.status} ${response.statusText}: ${pageLink}`,
            'UPSTREAM_ERROR',
          )
        }

        const text = await response.text()
        if (!text) {
          currentKey = ''
          continue
        }

        try {
          const unpacked = unpackPacker(text)
          const baseLinkMatch = unpacked.match(/pix\s*=\s*['"]([^'"]+)['"]/)
          const imageLinkMatch = unpacked.match(/pvalue\s*=\s*\[[^\]]*['"]([^'"]+)['"]/)
            || unpacked.match(/pvalue\s*=\s*['"]([^'"]+)['"]/)
          if (baseLinkMatch && imageLinkMatch) {
            const base = baseLinkMatch[1].replace(/\/$/, '')
            const image = imageLinkMatch[1].replace(/^\//, '')
            imageUrl = `https:${base}/${image}`
          }
        } catch {
          // Some responses may be empty / already unpacked; retry without key.
          currentKey = ''
        }
      }

      if (!imageUrl) {
        throw new SourceError(
          `MangaHere: failed to extract image for page ${i}`,
          'PARSE_ERROR',
        )
      }

      resultPages.push({ url: imageUrl })
    }

    return resultPages
  }

  /**
   * Extract the AJAX signing key from the reader page's packed bootstrap script.
   *
   * @param html - Full HTML of the reader page.
   * @returns The signing key string.
   * @throws {SourceError} 'PARSE_ERROR' if the key cannot be extracted.
   */
  private extractAshxKey(html: string): string {
    const scriptStart = html.indexOf('eval(function(p,a,c,k,e,d)')
    if (scriptStart === -1) {
      throw new SourceError('MangaHere: key packed script not found', 'PARSE_ERROR')
    }
    const scriptEnd = html.indexOf('</script>', scriptStart)
    const packed = html.slice(scriptStart, scriptEnd === -1 ? undefined : scriptEnd)

    let unpacked: string
    try {
      unpacked = unpackPacker(packed)
    } catch (err) {
      throw new SourceError('MangaHere: failed to unpack key script', 'PARSE_ERROR', err)
    }

    // The unpacked bootstrap evaluates to a single quoted string (the key).
    const keyMatch = unpacked.match(/['"]([^'"]+)['"]\s*;?\s*$/)
    if (!keyMatch) {
      throw new SourceError('MangaHere: signing key not found in unpacked script', 'PARSE_ERROR')
    }
    return keyMatch[1]
  }

  /**
   * GET a URL with MangaHere's required adult cookie and return a Cheerio instance.
   *
   * @param url - URL to fetch.
   * @returns Loaded Cheerio document.
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' on non-HTML body.
   */
  private async getHtml(url: string): Promise<ReturnType<typeof load>> {
    const response = await this.rawGet(url)
    const text = await response.text()
    try {
      return load(text)
    } catch (err) {
      throw new SourceError(
        `MangaHere: failed to parse HTML from ${url}`,
        'PARSE_ERROR',
        err,
      )
    }
  }

  /**
   * Issue a GET request with the adapter's standard headers, timeout, and adult cookie.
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
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'User-Agent': 'skald-scan/sources (+https://github.com/skald-scan)',
          Cookie: ADULT_COOKIE,
        },
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `MangaHere network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError(`MangaHere rate limited (429): ${url}`, 'RATE_LIMITED')
    }
    if (!response.ok) {
      if (response.status === 404) {
        throw new SourceError(`MangaHere not found: ${url}`, 'NOT_FOUND')
      }
      throw new SourceError(
        `MangaHere HTTP ${response.status} ${response.statusText}: ${url}`,
        'UPSTREAM_ERROR',
      )
    }
    return response
  }
}

/**
 * Build the per-language translations map.
 *
 * MangaHere is English-only, so every field is grouped under `en`.
 *
 * @param title - Canonical title.
 * @param description - Canonical description (may be null).
 * @param tags - Genre / tag list.
 * @returns A `SourceMangaTranslations` object.
 */
function buildTranslations(
  title: string,
  description: string | null,
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (title) titles.en = title

  const descriptions: Record<string, string> = {}
  if (description) descriptions.en = description

  const resultTags: Record<string, string[]> = {}
  if (tags.length > 0) resultTags.en = tags

  return { titles, descriptions, altTitles: {}, tags: resultTags }
}

/**
 * Extract a chapter number from the chapter title and / or chapter id.
 *
 * @param title - Chapter title text.
 * @param chapterId - Chapter id such as `one_piece/chapter_005`.
 * @returns The parsed chapter number, or `0` if no number can be found.
 */
function extractChapterNumber(title: string | null, chapterId: string): number {
  const haystack = [title, chapterId].filter((s): s is string => Boolean(s))

  for (const text of haystack) {
    // Match "Chapter 5", "Ch. 5.5", "chapter_005", "c005", etc.
    const match = text.match(/(?:ch(?:apter)?|c)[\s._-]*(\d+(?:\.\d+)?)/i)
      || text.match(/(?:vol\.?\s*\d+[\s._-]*)?ch(?:apter)?[\s._-]*(\d+(?:\.\d+)?)/i)
    if (match) {
      const n = Number.parseFloat(match[1])
      if (Number.isFinite(n)) return n
    }
  }

  // Fallback: last decimal number before the end of the chapter slug.
  const slug = chapterId.split('/').pop() ?? ''
  const fallback = slug.match(/(\d+(?:\.\d+)?)(?!.*\d)/)
  if (fallback) {
    const n = Number.parseFloat(fallback[1])
    if (Number.isFinite(n)) return n
  }

  return 0
}

/**
 * Extract a volume number from the chapter title, if present.
 *
 * @param title - Chapter title text.
 * @returns Volume string (e.g. "1") or null.
 */
function extractVolume(title: string | null): string | null {
  if (!title) return null
  const match = title.match(/vol\.?\s*(\d+)/i)
  return match?.[1] ?? null
}

/**
 * Unpack a Dean Edwards `eval(function(p,a,c,k,e,d)...)` packed script.
 *
 * The packer compresses JavaScript by replacing repeated identifiers with short
 * base-N tokens. This function rebuilds the dictionary and substitutes tokens
 * back into the payload.
 *
 * @param packedSource - The raw packed script source.
 * @returns The unpacked JavaScript source.
 * @throws {Error} If the packed format cannot be recognised.
 */
function unpackPacker(packedSource: string): string {
  // Matches: }('payload', radix, count, 'keyword1|keyword2|...'
  const argsRegex = /}\s*\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:[^'\\]|\\.)*)'\s*[,)]/
  const match = argsRegex.exec(packedSource)
  if (!match) {
    throw new Error('Invalid Packer format or unable to parse safely.')
  }

  const payload = match[1]
  const radix = Number.parseInt(match[2], 10)
  const count = Number.parseInt(match[3], 10)
  const keywords = match[4].split('|')

  if (!Number.isFinite(radix) || radix <= 0 || !Number.isFinite(count) || count <= 0) {
    throw new Error('Invalid Packer radix or count.')
  }

  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'

  const toBase = (n: number): string => {
    if (n < radix) return chars[n]
    return toBase(Math.floor(n / radix)) + chars[n % radix]
  }

  const dictionary: Record<string, string> = {}
  for (let i = 0; i < count; i++) {
    const key = toBase(i)
    const word = keywords[i]
    dictionary[key] = word && word.length > 0 ? word : key
  }

  return payload.replace(/\b\w+\b/g, token => dictionary[token] ?? token)
}
