import { SourceError } from '../../types'
import { finalizeSearchResults } from '../../utils/search'

import { MangaStatus } from '../../constants'
import {
  buildMangaDexCoverUrl,
  MangaDexClient,
  MangaDexClientError,
  type MangaDexClientOptions,
} from './client'
import type {
  MangaDexLocalizedString,
  MangaDexManga,
} from './types'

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

// Status normalization. Matches the mapping previously inlined in
// apps/dashboard/server/services/import-manga.ts. Exported so existing services
// can keep using it during the migration window.
export function mapMangaDexStatus(status?: string): MangaStatus {
  switch (status) {
    case 'completed': return MangaStatus.Completed
    case 'hiatus': return MangaStatus.Hiatus
    case 'cancelled': return MangaStatus.Cancelled
    default: return MangaStatus.Ongoing
  }
}

function isMangaDexHostedChapter(attrs: {
  isUnavailable?: boolean
  externalUrl?: string | null
  pages?: number
}): boolean {
  if (attrs.isUnavailable === true) return false
  const externalUrl = attrs.externalUrl?.trim()
  if (externalUrl && (attrs.pages ?? 0) === 0) return false
  return true
}

function mapMangaDexOriginalLanguage(
  lang: string | null | undefined
): SourceManga['originFormat'] {
  if (!lang) return null
  const base = lang.toLowerCase().split('-')[0]
  switch (base) {
    case 'ja': return 'manga'
    case 'ko': return 'manhwa'
    case 'zh': return 'manhua'
    default: return null
  }
}

// Pick the best localized string from a MangaDex localized map.
// Preference order: en → ja-ro → ja → first available.
export function pickLocalized(values: MangaDexLocalizedString): string | null {
  const preferred = values.en ?? values['ja-ro'] ?? values.ja
  if (preferred) {
    return preferred
  }
  const first = Object.values(values)[0]
  return first ?? null
}

// Resolve both author and artist names with one fetch per unique author id.
// Many manga have the same person as both author and artist; without dedup
// we'd call client.getAuthor() twice for the same id.
async function resolveRelationshipNames(
  client: MangaDexClient,
  mdManga: MangaDexManga,
): Promise<{ author: string | null; artist: string | null }> {
  const authorRel = mdManga.relationships?.find(rel => rel.type === 'author')
  const artistRel = mdManga.relationships?.find(rel => rel.type === 'artist')
  const uniqueIds = new Set<string>()
  if (authorRel?.id) uniqueIds.add(authorRel.id)
  if (artistRel?.id) uniqueIds.add(artistRel.id)

  const namesById = new Map<string, string>()
  await Promise.all([...uniqueIds].map(async (id) => {
    try {
      const response = await client.getAuthor(id)
      namesById.set(id, response.data.attributes.name)
    } catch (err) {
      // Only swallow 404s (author not found). Log other errors so we don't
      // silently hide upstream outages/rate limits.
      if (err instanceof MangaDexClientError && err.status === 404) return
      console.warn(`[MangaDexSource] Author lookup failed for ${id}:`, String(err))
    }
  }))

  return {
    author: authorRel?.id ? (namesById.get(authorRel.id) ?? null) : null,
    artist: artistRel?.id ? (namesById.get(artistRel.id) ?? null) : null,
  }
}

function resolveCoverRelationship(mdManga: MangaDexManga): { id: string; fileName?: string } | null {
  const rel = mdManga.relationships?.find(r => r.type === 'cover_art')
  if (!rel) return null
  return { id: rel.id, fileName: rel.attributes?.fileName }
}

// Build the per-language translation map from a MangaDex manga's attributes.
function buildTranslations(attrs: MangaDexManga['attributes']): SourceMangaTranslations {
  const titles: Record<string, string> = { ...attrs.title }

  const descriptions: Record<string, string> = { ...(attrs.description ?? {}) }

  const altTitles: Record<string, string[]> = {}
  for (const entry of attrs.altTitles ?? []) {
    for (const [lang, value] of Object.entries(entry)) {
      if (typeof value === 'string' && value.length > 0) {
        (altTitles[lang] ??= []).push(value)
      }
    }
  }

  const tags: Record<string, string[]> = {}
  const tagList = attrs.tags ?? []
  if (tagList.length > 0) {
    const languages = new Set<string>()
    for (const tag of tagList) {
      for (const lang of Object.keys(tag.attributes.name)) {
        languages.add(lang)
      }
    }
    for (const lang of languages) {
      const names: string[] = []
      for (const tag of tagList) {
        const nameMap = tag.attributes.name
        const name = nameMap[lang] ?? Object.values(nameMap)[0] ?? ''
        if (typeof name === 'string' && name.length > 0) {
          names.push(name)
        }
      }
      if (names.length > 0) {
        tags[lang] = names
      }
    }
  }

  return { titles, descriptions, altTitles, tags }
}

// MangaDex adapter. Wraps MangaDexClient and owns ALL MangaDex-specific
// extraction logic so services can consume the MangaSource interface
// without knowing which provider backs it.
export class MangaDexSource implements MangaSource {
  readonly id = 'mangadex'
  readonly name = 'MangaDex'
  private readonly client: MangaDexClient

  constructor(client: MangaDexClient)
  constructor(options: MangaDexClientOptions)
  constructor(input: MangaDexClient | MangaDexClientOptions) {
    this.client = input instanceof MangaDexClient ? input : new MangaDexClient(input)
  }

  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    try {
    const response = await this.client.searchManga(query, {
      limit: options.limit,
      offset: options.offset,
      includes: ['cover_art'],
      contentRating: options.contentRating,
    })

    // Search responses embed cover_art under `included` (no attributes on the
    // manga relationship). Build a fileName lookup map.
    const coverFileNames = new Map<string, string>()
    for (const cover of response.included ?? []) {
      if (cover.type === 'cover_art' && cover.attributes?.fileName) {
        coverFileNames.set(cover.id, cover.attributes.fileName)
      }
    }

    const results = response.data.map((entry): SourceSearchResult => {
      const title = pickLocalized(entry.attributes.title) ?? 'Unknown'
      const description = entry.attributes.description
        ? pickLocalized(entry.attributes.description)
        : null
      const tags = entry.attributes.tags
        ?.map(tag => pickLocalized(tag.attributes.name))
        .filter((name): name is string => Boolean(name)) ?? []

      const rel = entry.relationships?.find(r => r.type === 'cover_art')
      const coverFileName = rel?.attributes?.fileName
        ?? (rel ? coverFileNames.get(rel.id) : undefined)
      const coverUrl = coverFileName
        ? buildMangaDexCoverUrl(entry.id, coverFileName, { size: 256 })
        : null

      return {
        id: entry.id,
        title,
        description,
        coverUrl,
        status: entry.attributes.status ? mapMangaDexStatus(entry.attributes.status) : null,
        tags,
        localeTitles: { ...entry.attributes.title },
        startYear: entry.attributes.year ?? null
      }
    })

    return { data: finalizeSearchResults(results), total: response.total }
    } catch (err) {
      if (err instanceof MangaDexClientError) {
        throw new SourceError(
          err.message,
          err.status === 404 ? 'NOT_FOUND'
            : err.status === 429 ? 'RATE_LIMITED'
            : 'UPSTREAM_ERROR',
          err
        )
      }
      throw err
    }
  }

  async getManga(mangaId: string): Promise<SourceManga> {
    try {
    const response = await this.client.getManga(mangaId)
    const mdManga = response.data
    const attrs = mdManga.attributes

    const title = pickLocalized(attrs.title) ?? 'Unknown'
    const description = attrs.description ? pickLocalized(attrs.description) : null
    const status = mapMangaDexStatus(attrs.status)
    const tags = attrs.tags
      ?.map(tag => pickLocalized(tag.attributes.name))
      .filter((name): name is string => Boolean(name)) ?? []

    const structuredTags = (attrs.tags ?? [])
      .map(tag => {
        const name = pickLocalized(tag.attributes.name)
        if (!name) return null
        return {
          name,
          group: tag.attributes.group
        }
      })
      .filter((tag): tag is { name: string, group: string } => tag != null)

    const { author, artist } = await resolveRelationshipNames(this.client, mdManga)

    const coverRel = resolveCoverRelationship(mdManga)
    let coverUrl = coverRel?.fileName
      ? buildMangaDexCoverUrl(mdManga.id, coverRel.fileName)
      : null

    // The client's getManga() doesn't request `includes[]=cover_art`, so the
    // relationship is usually missing. Fall back to the /cover endpoint.
    if (!coverUrl) {
      try {
        const coverArt = await this.client.getCoverArt(mdManga.id)
        if (coverArt) {
          coverUrl = buildMangaDexCoverUrl(mdManga.id, coverArt.attributes.fileName)
        }
      } catch {
        // cover not found — leave null
      }
    }

    let follows = 0
    try {
      const stats = await this.client.getMangaStatistics(mdManga.id)
      follows = stats.follows
    } catch {
      // statistics are best-effort for seed scoring
    }

    const originFormat = mapMangaDexOriginalLanguage(attrs.originalLanguage)

    return {
      id: mdManga.id,
      title,
      description,
      status,
      tags,
      author,
      artist,
      coverUrl,
      translations: buildTranslations(attrs),
      startYear: attrs.year ?? null,
      originFormat,
      isWebtoon: originFormat === 'manhwa',
      contentRating: attrs.contentRating ?? null,
      structuredTags,
      popularity: follows > 0
        ? { signals: [{ kind: 'follows', value: follows }] }
        : undefined
    }
    } catch (err) {
      if (err instanceof MangaDexClientError) {
        throw new SourceError(
          err.message,
          err.status === 404 ? 'NOT_FOUND'
            : err.status === 429 ? 'RATE_LIMITED'
            : 'UPSTREAM_ERROR',
          err
        )
      }
      throw err
    }
  }

  async getMangaChapters(
    mangaId: string,
    options: SourceChapterOptions = {},
  ): Promise<{ data: SourceChapter[]; total: number }> {
    try {
    const { data: mdChapters, total } = await this.client.getAllMangaChapters(mangaId, {
      language: options.language,
      includeUnavailable: options.includeUnavailable,
    })

    // Filter out chapters with non-finite chapter numbers.
    const chapters: SourceChapter[] = []
    for (const mdChapter of mdChapters) {
      const attrs = mdChapter.attributes
      // Skip chapters with null/missing chapter numbers instead of defaulting
      // to 0. Some oneshots/manga leave chapter null.
      const chapterStr = attrs.chapter
      if (!chapterStr) continue
      const chapterNumber = Number.parseFloat(chapterStr)
      if (!Number.isFinite(chapterNumber)) continue

      const scanlatorRel = mdChapter.relationships?.find(r => r.type === 'scanlation_group')

      chapters.push({
        id: mdChapter.id,
        title: attrs.title ?? null,
        chapterNumber,
        language: attrs.translatedLanguage ?? 'en',
        pagesCount: attrs.pages,
        isUnavailable: !isMangaDexHostedChapter(attrs),
        scanlatorId: scanlatorRel?.id ?? null,
        volume: attrs.volume ?? null,
        externalUrl: attrs.externalUrl ?? null,
      })
    }

    return { data: chapters, total }
    } catch (err) {
      if (err instanceof MangaDexClientError) {
        throw new SourceError(
          err.message,
          err.status === 404 ? 'NOT_FOUND'
            : err.status === 429 ? 'RATE_LIMITED'
            : 'UPSTREAM_ERROR',
          err
        )
      }
      throw err
    }
  }

  async getChapterPages(chapterId: string): Promise<SourceChapterPage[]> {
    try {
    const pages = await this.client.getChapterPages(chapterId)
    return pages.map((page): SourceChapterPage => ({
      url: page.url,
      dataSaverUrl: page.dataSaverUrl,
    }))
    } catch (err) {
      if (err instanceof MangaDexClientError) {
        throw new SourceError(
          err.message,
          err.status === 404 ? 'NOT_FOUND'
            : err.status === 429 ? 'RATE_LIMITED'
            : 'UPSTREAM_ERROR',
          err
        )
      }
      throw err
    }
  }
}
