// ComicK (comick.art) source adapter.
//
// ComicK exposes a hybrid surface: a public JSON API under `/api/...` for
// search, chapter lists, and chapter pages, plus an HTML comic page at
// `/comic/<slug>` that embeds a `<script id="comic-data">` JSON blob with the
// full comic metadata. This adapter talks to both and normalises everything
// into the `MangaSource` contract.
//
// All HTTP goes through the shared `HttpClient` (constructor-injectable for tests).
// The only HTML parsing is extracting the embedded comic JSON, via the thin
// `html.ts` wrapper around node-html-parser.

import { load } from '../../html'
import { BROWSER_USER_AGENT, HttpClient, fetchJson, fetchText } from '../../http'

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
  LocaleTitles,
} from '../../types'
import { SourceError } from '../../types'
import { finalizeSearchResults, mergeLocaleTitles } from '../../utils/search'

/** ComicK base URL (HTML host). The JSON API lives under `${baseUrl}/api`. */
const COMICK_BASE_URL = 'https://comick.art'

/** Default per-page size for search. ComicK ignores absurd values. */
const DEFAULT_SEARCH_LIMIT = 20

/** Default request timeout (ms). */
const DEFAULT_TIMEOUT_MS = 15_000

/**
 * Map ComicK's numeric status to the local MangaStatus enum.
 *
 * ComicK encodes status as a number: `1` = ongoing, `2` = completed,
 * `3` = cancelled, `4` = hiatus. Anything we can't map defaults to Ongoing
 * (the safest label for catalog UI).
 */
function mapComickStatus(status: number | null | undefined): MangaStatus {
  switch (status) {
    case 2: return MangaStatus.Completed
    case 3: return MangaStatus.Cancelled
    case 4: return MangaStatus.Hiatus
    case 1:
    default:
      return MangaStatus.Ongoing
  }
}

function mapComickCountry(country: string | null | undefined): SourceManga['originFormat'] {
  if (!country) return null
  switch (country.trim().toLowerCase()) {
    case 'jp':
    case 'ja': return 'manga'
    case 'kr':
    case 'ko': return 'manhwa'
    case 'cn':
    case 'zh':
    case 'hk':
    case 'tw': return 'manhua'
    default: return null
  }
}

function mapComickContentRating(
  rating: string | null | undefined
): SourceManga['contentRating'] {
  if (!rating) return null
  switch (rating.trim().toLowerCase()) {
    case 'safe': return 'safe'
    case 'suggestive': return 'suggestive'
    case 'erotica': return 'erotica'
    case 'pornographic': return 'pornographic'
    default: return null
  }
}

/** Options accepted by the ComicK source constructor. */
export interface ComickSourceOptions {
  /** Override the base URL (default `https://comick.art`). Used by self-hosters / tests. */
  baseUrl?: string
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

// ─── Upstream JSON shapes ───────────────────────────────────────────────────
// These describe only the fields this adapter reads. ComicK returns many more;
// we intentionally keep the surface narrow so upstream drift is contained.

interface ComickSearchItem {
  id: number
  slug: string
  title: string | null
  desc: string | null
  status: number | null
  default_thumbnail: string | null
  /** Upstream drifts between array / object / string — normalize before use. */
  md_titles?: unknown
  md_comic_md_genres?: unknown
  content_rating?: string | null
}

interface ComickSearchResponse {
  data: ComickSearchItem[]
  total?: number
  limit?: number
  next_cursor?: string | null
  prev_cursor?: string | null
}

interface ComickGenre {
  md_genres: { name: string }
}

interface ComickAltTitle {
  title: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Pull a display title out of string | `{ title }` shapes. */
function titleFromUnknown(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  if (isRecord(value) && typeof value.title === 'string') {
    const trimmed = value.title.trim()
    return trimmed || null
  }
  return null
}

/**
 * ComicK historically returned `md_titles` as `[{ title }]`, but live payloads
 * sometimes ship an object map (lang → title) or a single `{ title }` — both
 * make `.map` throw. Normalize every known shape into `{ title }[]`.
 */
function normalizeComickAltTitles(value: unknown): ComickAltTitle[] {
  if (value == null) return []

  if (Array.isArray(value)) {
    const out: ComickAltTitle[] = []
    for (const entry of value) {
      const title = titleFromUnknown(entry)
      if (title) out.push({ title })
    }
    return out
  }

  if (typeof value === 'string') {
    const title = value.trim()
    return title ? [{ title }] : []
  }

  if (!isRecord(value)) return []

  // Single `{ title: "..." }` object (not a lang map).
  if ('title' in value && (typeof value.title === 'string' || value.title === null)) {
    const title = titleFromUnknown(value)
    return title ? [{ title }] : []
  }

  // Lang / index map → title | title[] | { title }.
  const out: ComickAltTitle[] = []
  for (const entry of Object.values(value)) {
    if (Array.isArray(entry)) {
      for (const item of entry) {
        const title = titleFromUnknown(item)
        if (title) out.push({ title })
      }
      continue
    }
    const title = titleFromUnknown(entry)
    if (title) out.push({ title })
  }
  return out
}

function normalizeComickGenres(value: unknown): ComickGenre[] {
  if (!Array.isArray(value)) return []
  const out: ComickGenre[] = []
  for (const entry of value) {
    if (!isRecord(entry) || !isRecord(entry.md_genres)) continue
    const name = entry.md_genres.name
    if (typeof name === 'string' && name.trim()) {
      out.push({ md_genres: { name: name.trim() } })
    }
  }
  return out
}

function buildComickLocaleTitles(primary: string | null | undefined, mdTitles: unknown): LocaleTitles {
  const titles = mergeLocaleTitles(
    primary?.trim() ? { en: primary.trim() } : undefined
  )
  const used = new Set(Object.values(titles))
  for (const alt of normalizeComickAltTitles(mdTitles)) {
    const value = alt.title?.trim()
    if (!value || used.has(value)) continue
    if (/[\uac00-\ud7af]/.test(value)) {
      if (!titles.ko) {
        titles.ko = value
        used.add(value)
      } else if (!titles['ko-ro']) {
        titles['ko-ro'] = value
        used.add(value)
      }
    } else if (/[\u3040-\u9fff\u3400-\u4dbf]/.test(value)) {
      if (!titles.ja) {
        titles.ja = value
        used.add(value)
      } else if (!titles['ja-ro']) {
        titles['ja-ro'] = value
        used.add(value)
      }
    } else if (!titles['ja-ro']) {
      titles['ja-ro'] = value
      used.add(value)
    }
  }
  return titles
}

function buildComickSearchLocaleTitles(item: ComickSearchItem): LocaleTitles {
  return buildComickLocaleTitles(item.title, item.md_titles)
}

/** Shape of the JSON embedded in `/comic/<slug>#comic-data`. */
interface ComickComicData {
  hid: string
  slug: string
  title: string
  desc: string | null
  status: number
  year: number | null
  country: string | null
  content_rating?: string | null
  default_thumbnail: string | null
  md_titles?: unknown
  md_comic_md_genres?: unknown
}

interface ComickChapter {
  hid: string
  chap: string | null
  title: string | null
  vol: string | null
  lang: string
  created_at: string | null
  up_count: number | null
  down_count: number | null
  group_name?: string[] | null
}

interface ComickChapterListResponse {
  data: ComickChapter[]
  total: number
  limit: number
  page: number
}

interface ComickChapterImage {
  url: string
  page?: number
}

interface ComickChapterPagesResponse {
  chapter: {
    hid: string
    images?: ComickChapterImage[]
    md_groups?: Array<{ name: string }> | null
  }
}

/**
 * Build the per-language translations map from a ComicK comic.
 *
 * Primary + alternate titles are mapped into locale keys (`ko`, `ja`, …) when
 * script heuristics match; leftovers stay in `altTitles.en` for FTS.
 */
function buildTranslations(comic: ComickComicData): SourceMangaTranslations {
  const titles = buildComickLocaleTitles(comic.title, comic.md_titles)

  const descriptions: Record<string, string> = {}
  if (comic.desc) descriptions.en = comic.desc

  const altTitles: Record<string, string[]> = {}
  const placed = new Set(Object.values(titles))
  const leftovers = normalizeComickAltTitles(comic.md_titles)
    .map(t => t.title)
    .filter((t): t is string => typeof t === 'string' && t.length > 0 && !placed.has(t))
  if (leftovers.length > 0) altTitles.en = leftovers

  const tags: Record<string, string[]> = {}
  const genreNames = normalizeComickGenres(comic.md_comic_md_genres)
    .map(g => g.md_genres.name)
    .filter((n): n is string => Boolean(n))
  if (genreNames.length > 0) tags.en = genreNames

  return { titles, descriptions, altTitles, tags }
}

/**
 * ComicK manga source.
 *
 * Implements the `MangaSource` contract against ComicK's public JSON API and
 * the embedded `<script id="comic-data">` JSON on each comic page. Search,
 * manga detail, chapter listing, and chapter pages are all supported, making
 * this a `FULL` priority source.
 *
 * @example
 * ```ts
 * const comick = new ComickSource()
 * const { data } = await comick.searchManga('solo leveling', { limit: 10 })
 * const manga = await comick.getManga(data[0].id)
 * const chapters = await comick.getMangaChapters(manga.id)
 * const pages = await comick.getChapterPages(chapters.data[0].id)
 * ```
 */
export class ComickSource implements MangaSource {
  readonly id = 'comick'
  readonly name = 'ComicK'

  private readonly baseUrl: string
  private readonly apiUrl: string
  private readonly client: HttpClient

  /**
   * @param options - Optional overrides (baseUrl, fetch, timeoutMs).
   */
  constructor(options: ComickSourceOptions = {}) {
    this.baseUrl = options.baseUrl ?? COMICK_BASE_URL
    this.apiUrl = `${this.baseUrl}/api`
    this.client = new HttpClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      headers: {
        Accept: 'application/json, text/html, */*',
        'User-Agent': BROWSER_USER_AGENT,
        Referer: this.baseUrl,
      },
    })
  }

  /**
   * Search ComicK's manga catalogue.
   *
   * ComicK's `/api/search` endpoint is cursor-paginated; this adapter maps
   * the `SourceSearchOptions.offset` onto the page index
   * (`page = floor(offset / limit) + 1`) so callers can use the standard
   * limit/offset paging contract.
   *
   * @param query - Title to search for.
   * @param options - Optional `{ limit, offset, contentRating }`. `limit`
   *   defaults to 20 and is clamped to `[1, 100]`.
   * @returns Promise of `{ data: SourceSearchResult[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the response shape is
   *   unexpected.
   *
   * @example
   * ```ts
   * const { data, total } = await comick.searchManga('one piece', { limit: 5 })
   * ```
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const limit = Math.max(1, Math.min(100, options.limit ?? DEFAULT_SEARCH_LIMIT))
    const offset = Math.max(0, options.offset ?? 0)
    const page = Math.floor(offset / limit) + 1

    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
      page: String(page),
    })
    if (options.contentRating && options.contentRating.length > 0) {
      // ComicK accepts multiple `content_rating=` repeats.
      // We append them individually after building the base search params.
      params.delete('content_rating')
    }

    const url = `${this.apiUrl}/search?${params.toString()}${
      options.contentRating && options.contentRating.length > 0
        ? '&' + options.contentRating.map(c => `content_rating=${encodeURIComponent(c)}`).join('&')
        : ''
    }`

    const payload = await fetchJson<ComickSearchResponse>(this.client, url, { label: 'ComicK' })

    const items = Array.isArray(payload.data) ? payload.data : []
    const data = items.map((item): SourceSearchResult => ({
      id: item.slug,
      title: item.title ?? item.slug,
      description: item.desc ?? null,
      coverUrl: item.default_thumbnail ?? null,
      status: item.status != null ? mapComickStatus(item.status) : null,
      tags: normalizeComickGenres(item.md_comic_md_genres)
        .map(g => g.md_genres.name)
        .filter((n): n is string => Boolean(n)),
      localeTitles: buildComickSearchLocaleTitles(item),
    }))

    return { data: finalizeSearchResults(data), total: payload.total ?? data.length }
  }

  /**
   * Fetch full metadata for one ComicK comic by slug.
   *
   * Hits the HTML page `${baseUrl}/comic/<slug>` and extracts the JSON blob
   * embedded in `<script id="comic-data">`. This is the only HTML scrape in
   * the adapter; everything else is plain JSON.
   *
   * @param mangaId - ComicK comic slug (e.g. `solo-leveling-rqagi`).
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if the page has no `#comic-data`
   *   script, 'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if
   *   the embedded JSON cannot be parsed.
   *
   * @example
   * ```ts
   * const manga = await comick.getManga('solo-leveling-rqagi')
   * console.log(manga.title, manga.status)
   * ```
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const html = await fetchText(this.client, `${this.baseUrl}/comic/${encodeURIComponent(mangaId)}`, { label: 'ComicK' })
    const $ = load(html)
    const rawJson = $.find('#comic-data').text().trim()
    if (!rawJson) {
      throw new SourceError(
        `ComicK: no #comic-data script on /comic/${mangaId}`,
        'NOT_FOUND',
      )
    }

    let comic: ComickComicData
    try {
      comic = JSON.parse(rawJson) as ComickComicData
    } catch (err) {
      throw new SourceError(
        `ComicK: failed to parse #comic-data for ${mangaId}`,
        'PARSE_ERROR',
        err,
      )
    }

    return {
      id: comic.slug,
      title: comic.title || mangaId,
      description: comic.desc ?? null,
      status: mapComickStatus(comic.status),
      tags: normalizeComickGenres(comic.md_comic_md_genres)
        .map(g => g.md_genres.name)
        .filter((n): n is string => Boolean(n)),
      author: null,
      artist: null,
      coverUrl: comic.default_thumbnail ?? null,
      translations: buildTranslations(comic),
      originFormat: mapComickCountry(comic.country),
      isWebtoon: mapComickCountry(comic.country) === 'manhwa',
      contentRating: mapComickContentRating(comic.content_rating),
      startYear: comic.year ?? null
    }
  }

  /**
   * List chapters for a ComicK comic.
   *
   * Calls `${apiUrl}/comics/<slug>/chapter-list?page=<n>&limit=<n>` and paginates
   * until either the requested offset window is covered or the upstream list
   * is exhausted. ComicK returns chapters newest-first by default; the adapter
   * keeps that order so callers see the same shape the site shows.
   *
   * @param mangaId - ComicK comic slug.
   * @param options - Optional `{ language, includeUnavailable }`. `language`
   *   filters by ISO 639-1 code (e.g. `'en'`, `'ja'`); passing an array
   *   keeps chapters matching any of the codes.
   * @returns Promise of `{ data: SourceChapter[]; total }`. `total` reflects
   *   the total chapter count reported by ComicK (pre-language-filter).
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'RATE_LIMITED' on HTTP 429, 'PARSE_ERROR' if the response shape is
   *   unexpected.
   *
   * @example
   * ```ts
   * const { data } = await comick.getMangaChapters('solo-leveling-rqagi', {
   *   language: 'en',
   * })
   * ```
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    const langs = normalizeLanguages(options.language)
    const limit = 100 // ComicK's max per page; minimises round-trips.
    const filterLangs = langs.size > 0

    const collected: SourceChapter[] = []
    let page = 1
    let reportedTotal = 0

    // Cap at 50 pages of 100 = 5000 chapters to bound runaway loops on
    // misbehaving upstreams. Anything past that is almost certainly a bug.
    const maxPages = 50

    while (page <= maxPages) {
      const url = `${this.apiUrl}/comics/${encodeURIComponent(mangaId)}/chapter-list?page=${page}&limit=${limit}`
      const payload = await fetchJson<ComickChapterListResponse>(this.client, url, { label: 'ComicK' })
      reportedTotal = payload.total ?? reportedTotal

      const batch = Array.isArray(payload.data) ? payload.data : []
      if (batch.length === 0) break

      for (const ch of batch) {
        const parsed = this.toSourceChapter(mangaId, ch)
        if (!parsed) continue
        if (filterLangs && !langs.has(parsed.language)) continue
        collected.push(parsed)
      }

      if (batch.length < limit) break // last page reached
      page += 1
    }

    return { data: collected, total: reportedTotal || collected.length }
  }

  /**
   * Fetch the ordered image URLs for a single ComicK chapter.
   *
   * The `chapterId` carried by a `SourceChapter` is the composite
   * `<mangaSlug>/<chapterHid>-chapter-<chap>-<lang>` slug used in ComicK's
   * chapter-page URL. This adapter calls
   * `${apiUrl}/comics/<chapterId>` and reads `chapter.images[].url`.
   *
   * @param chapterId - Composite ComicK chapter id from `SourceChapter.id`.
   * @returns Promise of `SourceChapterPage[]` in reading order.
   * @throws {SourceError} code 'NOT_FOUND' if the chapter has no images,
   *   'UPSTREAM_ERROR' on network failure / non-2xx, 'PARSE_ERROR' if the
   *   response shape is unexpected.
   *
   * @example
   * ```ts
   * const pages = await comick.getChapterPages(chapters.data[0].id)
   * console.log(pages[0].url)
   * ```
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    const url = `${this.apiUrl}/comics/${chapterId}`
    const payload = await fetchJson<ComickChapterPagesResponse>(this.client, url, { label: 'ComicK' })
    const images = payload.chapter?.images
    if (!images || images.length === 0) {
      throw new SourceError(
        `ComicK: no images for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return images.map((img): SourceChapterPage => ({
      url: img.url,
      // ComicK serves a single resolution per image; there is no separate
      // data-saver CDN, so we leave the optional field unset.
    }))
  }

  // ─── Internal helpers ───────────────────────────────────────────────────

  /** Convert a raw ComicK chapter into the source-agnostic shape. */
  private toSourceChapter(
    mangaId: string,
    ch: ComickChapter,
  ): SourceChapter | null {
    // Skip chapters with no parseable chapter number — ComicK occasionally
    // emits oneshots/null entries that would otherwise land as chapter 0.
    const chapterNumber = ch.chap != null ? Number.parseFloat(ch.chap) : Number.NaN
    if (!Number.isFinite(chapterNumber)) return null

    return {
      id: `${mangaId}/${ch.hid}-chapter-${ch.chap ?? ''}-${ch.lang}`,
      title: ch.title ?? null,
      chapterNumber,
      language: ch.lang || 'en',
      pagesCount: 0, // ComicK's chapter list API does not include page counts.
      isUnavailable: false,
      scanlatorId: Array.isArray(ch.group_name) && ch.group_name.length > 0
        ? (ch.group_name[0] ?? null)
        : null,
      volume: ch.vol ?? null,
      externalUrl: null,
    }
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
