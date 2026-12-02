// AsuraScans source adapter (rewritten for Astro v5 migration).
//
// AsuraScans migrated from server-rendered HTML to an Astro v5 SPA with a
// separate API at api.asurascans.com. Manga metadata is embedded in
// <astro-island> props as serialized [type, value] tuples. Chapter pages
// are served from a predictable CDN URL pattern — no API auth needed.
//
// URL patterns (domain: asurascans.com):
//   Search:     /browse?page=N&name=QUERY  (Astro island data)
//   Series:     /comics/{slug}-fc4c7eba    (DOM + Astro islands)
//   Chapter:    /comics/{slug}-fc4c7eba/chapter/{n}
//   CDN images: https://cdn.asurascans.com/asura-images/chapters-restored/{slug}/{chapter}/{page:03d}.webp

import { HttpClient, fetchText, BROWSER_USER_AGENT } from '../../http'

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

/** AsuraScans base URL. */
const ASURA_BASE_URL = 'https://asurascans.com'

/** CDN host for chapter page images. */
const ASURA_CDN_URL = 'https://cdn.asurascans.com'

/** Suffix appended to all comic slugs in URLs. */
const SLUG_SUFFIX = '-fc4c7eba'

/** Browser-like User-Agent. */
const DEFAULT_USER_AGENT = BROWSER_USER_AGENT

/** Constructor options. */
export interface AsuraScansSourceOptions {
  fetch?: typeof fetch
  baseUrl?: string
  timeoutMs?: number
  userAgent?: string
}

// ─── Astro island data parser ─────────────────────────────────────────────

/** Decode an Astro [type, value] tuple to its raw value. */
function decodeTuple(val: unknown): unknown {
  if (!Array.isArray(val) || val.length !== 2 || typeof val[0] !== 'number') return val
  const [type, value] = val
  if (type === 0) return value
  if (type === 1) return Array.isArray(value) ? value.map(decodeTuple) : value
  return value
}

/** Recursively decode all [type, value] tuples in a parsed JSON object. */
function deepDecode(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(deepDecode)
  if (obj !== null && typeof obj === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = deepDecode(decodeTuple(v))
    }
    return out
  }
  return obj
}

/** Raw manga shape from Astro island data. */
interface AsuraSeries {
  id?: number
  slug?: string
  title?: string
  cover_url?: string
  status?: string
  description?: string
  genres?: Array<{ name: string; slug: string }>
  chapter_count?: number
  rating?: number
  author?: string
  type?: string
  banner_url?: string
}

/** Genre slugs to exclude (they appear in the same data arrays). */
const GENRE_SLUGS = new Set([
  'action', 'adventure', 'fantasy', 'martial-arts', 'murim', 'reincarnation',
  'revenge', 'romance', 'comedy', 'drama', 'mystery', 'sci-fi', 'supernatural',
  'thriller', 'horror', 'slice-of-life', 'sports', 'historical', 'psychological',
  'seinen', 'shounen', 'josei', 'game', 'system', 'magic', 'demon', 'tower',
  'isekai', 'regression', 'overpowered', 'genius-mc', 'tragedy', 'school-life',
  'villain', 'violence',
])

/**
 * Extract all manga objects from Astro island props in an HTML page.
 * Decodes HTML entities, parses JSON, decodes [type, value] tuples.
 */
function extractMangaFromHtml(html: string): AsuraSeries[] {
  const result = new Map<string, AsuraSeries>()

  for (const m of html.matchAll(/<astro-island[^>]+props="([^"]+)"/g)) {
    try {
      const decoded = m[1]!
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
      const raw = JSON.parse(decoded)
      const data = deepDecode(raw) as Record<string, unknown>

      // Check both 'items' (carousel/trending) and 'chapters' (latest updates)
      for (const key of ['items', 'chapters']) {
        const arr = data[key]
        if (!Array.isArray(arr)) continue
        for (const item of arr) {
          const obj = item as Record<string, unknown>
          const slug = (obj.slug ?? obj.comic_slug) as string | undefined
          const title = (obj.title ?? obj.comic_name) as string | undefined
          if (
            slug && title &&
            typeof slug === 'string' && typeof title === 'string' &&
            !GENRE_SLUGS.has(slug) && slug.length > 3 &&
            !slug.startsWith('project-') && !slug.startsWith('discord-') &&
            !slug.startsWith('bug-') && !slug.startsWith('welcome-') &&
            !slug.startsWith('scheduled-')
          ) {
            if (!result.has(slug)) {
              result.set(slug, obj as unknown as AsuraSeries)
            }
          }
        }
      }
    } catch {
      // skip unparseable islands
    }
  }

  return [...result.values()]
}

// ─── Status mapping ───────────────────────────────────────────────────────

function mapAsuraStatus(status: string | undefined): MangaStatus {
  switch (status?.trim().toLowerCase()) {
    case 'ongoing': return MangaStatus.Ongoing
    case 'hiatus': return MangaStatus.Hiatus
    case 'axed':
    case 'cancelled':
    case 'canceled':
    case 'dropped':
      return MangaStatus.Cancelled
    case 'completed':
    case 'complete':
      return MangaStatus.Completed
    default:
      return MangaStatus.Ongoing
  }
}

// ─── AsuraScansSource ─────────────────────────────────────────────────────

export class AsuraScansSource implements MangaSource {
  readonly id = 'asurascans'
  readonly name = 'AsuraScans'

  private readonly http: HttpClient
  private readonly baseUrl: string
  private readonly userAgent: string

  constructor(options: AsuraScansSourceOptions = {}) {
    this.baseUrl = (options.baseUrl ?? ASURA_BASE_URL).replace(/\/$/, '')
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT
    this.http = new HttpClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? 20_000,
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
  }

  /**
   * Search AsuraScans manga catalog.
   * Parses Astro island data from the /series page.
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const limit = options.limit ?? 20
    const offset = options.offset ?? 0
    const url = `${this.baseUrl}/`

    const html = await fetchText(this.http, url, { label: 'AsuraScans' })
    const allManga = extractMangaFromHtml(html)

    // Filter by query (case-insensitive title match)
    const q = query.trim().toLowerCase()
    const matching = q
      ? allManga.filter(m => typeof m.title === 'string' && m.title.toLowerCase().includes(q))
      : allManga

    const results = matching.slice(offset, offset + limit)

    const data: SourceSearchResult[] = results.map(m => ({
      id: m.slug ?? 'unknown',
      title: m.title ?? m.slug ?? 'Unknown',
      description: null,
      coverUrl: m.cover_url ?? null,
      status: m.status ? mapAsuraStatus(m.status) : null,
      tags: (m.genres ?? []).map(g => g.name),
      chapterCount: m.chapter_count ?? null,
      author: m.author ?? null
    }))

    return { data: finalizeSearchResults(data), total: data.length }
  }

  /**
   * Get manga detail by slug.
   * Fetches the series page and extracts data from Astro islands + DOM.
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const slug = mangaId.replace(SLUG_SUFFIX, '').replace(/^\//, '')
    const url = `${this.baseUrl}/`
    const html = await fetchText(this.http, url, { label: 'AsuraScans' })

    // Extract from Astro islands — find the matching manga by slug
    const allManga = extractMangaFromHtml(html)
    const manga = allManga.find(m => m.slug === slug)

    if (!manga) {
      throw new SourceError(`AsuraScans manga not found: ${mangaId}`, 'NOT_FOUND')
    }

    // Clean description (strip HTML tags)
    const cleanDesc = manga.description
      ? manga.description.replace(/<[^>]+>/g, '').trim() || null
      : null

    const tags = (manga.genres ?? []).map(g => g.name).filter(Boolean)

    return {
      id: slug,
      title: manga.title ?? slug,
      description: cleanDesc,
      status: mapAsuraStatus(manga.status),
      tags,
      author: manga.author ?? null,
      artist: null,
      coverUrl: manga.cover_url ?? null,
      translations: buildTranslations(manga.title ?? slug, cleanDesc, tags),
    }
  }

  /**
   * Get chapter list using chapter_count from the homepage Astro islands.
   * Chapters are generated 1..N since the site doesn't expose a chapter list API.
   */
  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    if (options.language && !matchesEnglish(options.language)) {
      return { data: [], total: 0 }
    }

    const slug = mangaId.replace(SLUG_SUFFIX, '').replace(/^\//, '')
    const url = `${this.baseUrl}/`
    const html = await fetchText(this.http, url, { label: 'AsuraScans' })

    // Find manga in Astro islands to get chapter_count
    const allManga = extractMangaFromHtml(html)
    const manga = allManga.find(m => m.slug === slug)
    const chapterCount = manga?.chapter_count ?? 0

    if (chapterCount === 0) {
      return { data: [], total: 0 }
    }

    // Generate chapters from chapter_count (newest first)
    const data: SourceChapter[] = []
    for (let i = chapterCount; i >= 1; i--) {
      data.push({
        id: `${slug}/${i}`,
        title: `Chapter ${i}`,
        chapterNumber: i,
        language: 'en',
        pagesCount: 0,
        isUnavailable: false,
        scanlatorId: 'asurascans',
        volume: null,
        externalUrl: null,
      })
    }

    return { data, total: data.length }
  }

  /**
   * Get chapter pages by constructing CDN URLs.
   * Pattern: cdn.asurascans.com/asura-images/chapters-restored/{slug}/{chapter}/{page:03d}.webp
   * Probes sequentially until 404 to determine page count.
   */
  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    // chapterId format: "{slug}/{chapterNumber}"
    const parts = chapterId.split('/')
    const slug = parts[0]
    const chapterNum = parts.slice(1).join('/') // handle multi-part slugs
    if (!slug || !chapterNum) {
      throw new SourceError(`AsuraScans: invalid chapterId format: ${chapterId}`, 'PARSE_ERROR')
    }

    // Try both CDN paths: 'chapters-restored' and 'chapters'
    // Different manga use different directories depending on migration status
    const cdnPaths = ['chapters-restored', 'chapters']
    let pages: SourceChapterPage[] = []

    for (const cdnPath of cdnPaths) {
      pages = []
      const maxProbe = 100

      for (let page = 1; page <= maxProbe; page++) {
        const pageNum = String(page).padStart(3, '0')
        const cdnUrl = `${ASURA_CDN_URL}/asura-images/${cdnPath}/${slug}/${chapterNum}/${pageNum}.webp`

        const response = await this.http.request(cdnUrl, {
          headers: { 'User-Agent': this.userAgent },
        })
        await response.body?.cancel().catch(() => {})

        if (response.status === 404) break
        if (response.status === 429) {
          throw new SourceError(
            `AsuraScans CDN rate limited while probing chapter ${chapterId}`,
            'RATE_LIMITED',
          )
        }
        if (!response.ok) {
          throw new SourceError(
            `AsuraScans CDN returned ${response.status} while probing chapter ${chapterId}`,
            'UPSTREAM_ERROR',
          )
        }

        pages.push({ url: cdnUrl })

        if (page % 10 === 0) await new Promise(r => setTimeout(r, 100))
      }

      // If we found pages with this path, use them
      if (pages.length > 0) break
    }

    if (pages.length === 0) {
      throw new SourceError(
        `AsuraScans: no pages found for chapter ${chapterId}`,
        'NOT_FOUND',
      )
    }

    return pages
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function matchesEnglish(language: string | string[]): boolean {
  const langs = Array.isArray(language) ? language : [language]
  return langs.some(l => l.toLowerCase().startsWith('en') || l === 'en-US')
}

function buildTranslations(
  title: string,
  description: string | null,
  tags: string[],
): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  if (title) titles.en = title
  const descriptions: Record<string, string> = {}
  if (description) descriptions.en = description
  return {
    titles,
    descriptions,
    altTitles: {},
    tags: tags.length ? { en: tags } : {},
  }
}
