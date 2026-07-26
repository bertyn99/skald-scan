// AniList source adapter.
//
// AniList is a metadata-only catalog: it knows titles, descriptions, genres,
// cover art, external links, but it does NOT host chapters or pages. The
// MangaSource contract still requires getMangaChapters / getChapterPages, so
// we implement them as SourceError{code:'NOT_FOUND'} throwers — that's the
// agreed "metadata-only, try the next source" signal for the orchestrator.
//
// Transport: graphql-request (GraphQLClient). Validation: valibot safeParse.

import { GraphQLClient, ClientError } from 'graphql-request'
import { safeParse } from 'valibot'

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
import type { AniListMedia } from './schema'
import {
  AniListSearchResponseSchema,
  AniListMediaResponseSchema,
} from './schema'

/** AniList GraphQL endpoint (single URL, POST only). */
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co'

/** ID prefix used so callers can round-trip `anilist:12345` → 12345. */
export const ANILIST_ID_PREFIX = 'anilist:'

/** Options accepted by the AniList source constructor. */
export interface AniListSourceOptions {
  /** Override fetch implementation (used by tests). */
  fetch?: typeof fetch
  /** Override the GraphQL URL (used by tests / self-hosters). */
  endpoint?: string
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number
}

/**
 * Map AniList's media status enum to the local MangaStatus enum.
 *
 * AniList uses `FINISHED` / `RELEASING` / `NOT_YET_RELEASED` / `CANCELLED` / `HIATUS`.
 * Anything we don't recognise becomes Ongoing (the safest default for catalog UI).
 */
function mapAniListStatus(status: AniListMedia['status']): MangaStatus {
  switch (status) {
    case 'FINISHED': return MangaStatus.Completed
    case 'CANCELLED': return MangaStatus.Cancelled
    case 'HIATUS': return MangaStatus.Hiatus
    case 'RELEASING':
    case 'NOT_YET_RELEASED':
    default:
      return MangaStatus.Ongoing
  }
}

/** Strip HTML from AniList's markdown-ish description strings. */
function stripHtml(input: string | null | undefined): string | null {
  if (!input) return null
  return input
    .replace(/<br\s*\/?>(?:\n)?/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim() || null
}

/** Pick the best title from an AniList title object (english → romaji → native → userPreferred). */
function pickAniListTitle(title: AniListMedia['title']): string {
  return title?.english ?? title?.romaji ?? title?.native ?? title?.userPreferred ?? 'Unknown'
}

function assignAniListLocaleTitles(title: AniListMedia['title']): Record<string, string> {
  const titles: Record<string, string> = {}
  if (title?.english) titles.en = title.english
  if (title?.native) {
    if (/[\uac00-\ud7af]/.test(title.native)) {
      titles.ko = title.native
      if (title.romaji) titles['ko-ro'] = title.romaji
    } else if (/[\u3040-\u9fff\u3400-\u4dbf]/.test(title.native)) {
      titles.ja = title.native
      if (title.romaji) titles['ja-ro'] = title.romaji
    } else {
      titles.ja = title.native
      if (title.romaji) titles['ja-ro'] = title.romaji
    }
  } else if (title?.romaji) {
    titles['ja-ro'] = title.romaji
  }
  return titles
}

/** Build the per-language translations map. AniList is single-language-ish; we put EN first. */
function buildTranslations(media: AniListMedia): SourceMangaTranslations {
  const titles = assignAniListLocaleTitles(media.title)
  const descriptions: Record<string, string> = {}
  const altTitles: Record<string, string[]> = {}

  if (media.synonyms?.length) {
    altTitles.en = media.synonyms.filter((s): s is string => Boolean(s))
  }

  const desc = stripHtml(media.description)
  if (desc) descriptions.en = desc

  const tags: Record<string, string[]> = {}
  if (media.genres?.length) tags.en = [...media.genres]

  return { titles, descriptions, altTitles, tags }
}

/** Pick the primary story author from AniList staff edges. */
function pickAniListStoryAuthor(media: AniListMedia & {
  staff?: { edges?: Array<{ role?: string | null, node?: { name?: { full?: string | null } | null } | null }> }
}): string | null {
  const edges = media.staff?.edges ?? []
  const story = edges.find(edge =>
    typeof edge.role === 'string' && /story|author/i.test(edge.role)
  )
  const name = story?.node?.name?.full
    ?? edges[0]?.node?.name?.full
  return name?.trim() || null
}

/**
 * AniList manga source — metadata-only.
 *
 * Implements the `MangaSource` contract against AniList's public GraphQL API.
 * Chapter/page methods throw `SourceError{code:'NOT_FOUND'}` because AniList
 * does not host chapter content; the orchestrator treats that as a signal to
 * try the next source.
 *
 * @example
 * ```ts
 * const anilist = new AniListSource()
 * const results = await anilist.searchManga('Pandora Hearts')
 * console.log(results.data[0].title)
 * ```
 */
export class AniListSource implements MangaSource {
  readonly id = 'anilist'
  readonly name = 'AniList'

  private readonly gqlClient: GraphQLClient

  /**
   * @param options - Optional overrides (fetch, endpoint, timeoutMs).
   */
  constructor(options: AniListSourceOptions = {}) {
    const endpoint = options.endpoint ?? ANILIST_GRAPHQL_URL
    this.gqlClient = new GraphQLClient(endpoint, {
      fetch: options.fetch,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    })
  }

  /**
   * Search AniList's manga catalog via GraphQL.
   *
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure or GraphQL errors,
   *   'PARSE_ERROR' if the response shape is unexpected.
   */
  async searchManga(
    query: string,
    options: SourceSearchOptions = {},
  ): Promise<{ data: SourceSearchResult[]; total: number }> {
    const perPage = Math.max(1, Math.min(50, options.limit ?? 20))
    const page = Math.max(1, Math.floor((options.offset ?? 0) / perPage) + 1)

    const graphql = `
      query ($search: String!, $perPage: Int!, $page: Int!) {
        Page(perPage: $perPage, page: $page) {
          pageInfo { total currentPage lastPage perPage hasNextPage }
          media(type: MANGA, search: $search, sort: SEARCH_MATCH) {
            id
            idMal
            title { romaji english native userPreferred }
            description
            status
            chapters
            startDate { year }
            staff(perPage: 1) { edges { role node { name { full } } } }
            coverImage { extraLarge large medium }
            genres
            siteUrl
          }
        }
      }`

    const rawData = await this.runQuery(graphql, {
      search: query,
      perPage,
      page,
    })

    const result = safeParse(AniListSearchResponseSchema, rawData)
    if (!result.success) {
      throw new SourceError('AniList search: invalid response shape', 'PARSE_ERROR', result.issues)
    }

    const pageData = result.output.Page
    const data = pageData.media.map((m): SourceSearchResult => {
      const staff = (m as typeof m & {
        staff?: { edges?: Array<{ role?: string | null, node?: { name?: { full?: string | null } | null } | null }> }
      }).staff
      const edges = staff?.edges ?? []
      const storyEdge = edges.find(edge => typeof edge.role === 'string' && /story|author/i.test(edge.role))
      const author = storyEdge?.node?.name?.full?.trim() || edges[0]?.node?.name?.full?.trim() || null
      return {
        id: `${ANILIST_ID_PREFIX}${m.id}`,
        title: pickAniListTitle(m.title),
        description: stripHtml(m.description),
        coverUrl: m.coverImage?.extraLarge ?? m.coverImage?.large ?? m.coverImage?.medium ?? null,
        status: mapAniListStatus(m.status),
        tags: m.genres ?? [],
        chapterCount: m.chapters ?? null,
        localeTitles: assignAniListLocaleTitles(m.title),
        startYear: m.startDate?.year ?? null,
        author
      }
    })

    return { data: finalizeSearchResults(data), total: pageData.pageInfo.total }
  }

  /**
   * Fetch full metadata for one manga by AniList ID.
   *
   * @throws {SourceError} code 'NOT_FOUND' if no media by that id, 'UPSTREAM_ERROR' on GraphQL errors.
   */
  async getManga(mangaId: string): Promise<SourceManga> {
    const id = parseAniListId(mangaId)

    const graphql = `
      query ($id: Int!) {
        Media(id: $id, type: MANGA) {
          id
          idMal
          title { romaji english native userPreferred }
          description
          status
          chapters
          volumes
          coverImage { extraLarge large medium }
          genres
          synonyms
          externalLinks { id url site type language }
          siteUrl
          averageScore
          meanScore
          favourites
          countryOfOrigin
          isAdult
          startDate { year month day }
          endDate { year month day }
          staff(perPage: 5) {
            edges {
              role
              node { name { full } }
            }
          }
        }
      }`

    const rawData = await this.runQuery(graphql, { id })

    const result = safeParse(AniListMediaResponseSchema, rawData)
    if (!result.success || !result.output.Media) {
      throw new SourceError(`AniList media ${id} not found`, 'NOT_FOUND')
    }

    return this.toSourceManga(result.output.Media)
  }

  /**
   * AniList does not host chapters — always throws.
   *
   * @throws {SourceError} code 'NOT_FOUND' — the orchestrator signal to try another source.
   */
  async getMangaChapters(
    _mangaId: string,
    _options?: SourceChapterOptions,
  ): Promise<{ data: SourceChapter[]; total: number }> {
    throw new SourceError('AniList does not provide chapters', 'NOT_FOUND')
  }

  /**
   * AniList does not host chapter pages — always throws.
   *
   * @throws {SourceError} code 'NOT_FOUND' — the orchestrator signal to try another source.
   */
  async getChapterPages(_chapterId: string): Promise<SourceChapterPage[]> {
    throw new SourceError('AniList does not provide pages', 'NOT_FOUND')
  }

  /** Convert a raw AniList media object into our SourceManga shape. */
  private toSourceManga(media: AniListMedia & {
    staff?: { edges?: Array<{ role?: string | null, node?: { name?: { full?: string | null } | null } | null }> }
    countryOfOrigin?: string | null
    isAdult?: boolean | null
    favourites?: number | null
  }): SourceManga {
    return {
      id: `${ANILIST_ID_PREFIX}${media.id}`,
      title: pickAniListTitle(media.title),
      description: stripHtml(media.description),
      status: mapAniListStatus(media.status),
      tags: media.genres ?? [],
      author: pickAniListStoryAuthor(media),
      artist: null,
      coverUrl: media.coverImage?.extraLarge ?? media.coverImage?.large ?? media.coverImage?.medium ?? null,
      translations: buildTranslations(media),
      startYear: media.startDate?.year ?? null,
      originFormat: mapAniListCountry(media.countryOfOrigin),
      contentRating: media.isAdult ? 'mature' : 'safe',
      popularity: media.favourites
        ? { signals: [{ kind: 'favourites', value: media.favourites }] }
        : undefined
    }
  }

  /**
   * Execute a GraphQL query via graphql-request, mapping errors to SourceError.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / GraphQL errors,
   *   'RATE_LIMITED' on 429.
   */
  private async runQuery(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    try {
      return await this.gqlClient.request(query, variables) as Record<string, unknown>
    } catch (err) {
      if (err instanceof ClientError) {
        const status = err.response?.status ?? 0
        if (status === 429) {
          throw new SourceError('AniList rate limited (429)', 'RATE_LIMITED')
        }
        const gqlErrors = err.response?.errors
        if (gqlErrors?.length) {
          throw new SourceError(
            `AniList GraphQL error: ${gqlErrors[0]!.message}`,
            'UPSTREAM_ERROR',
            err,
          )
        }
        throw new SourceError(
          `AniList HTTP ${status}`,
          'UPSTREAM_ERROR',
          err,
        )
      }
      throw new SourceError(
        `AniList network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }
  }
}

function mapAniListCountry(country: string | null | undefined): SourceManga['originFormat'] {
  switch (country) {
    case 'JP': return 'manga'
    case 'KR': return 'manhwa'
    case 'CN':
    case 'TW': return 'manhua'
    default: return null
  }
}

/**
 * Parse an AniList manga id, accepting both raw integers and `anilist:12345` prefixed strings.
 *
 * @throws {SourceError} 'NOT_FOUND' if the value is not a positive integer.
 */
export function parseAniListId(input: string): number {
  const stripped = input.startsWith(ANILIST_ID_PREFIX)
    ? input.slice(ANILIST_ID_PREFIX.length)
    : input
  const id = Number.parseInt(stripped, 10)
  if (!Number.isFinite(id) || id <= 0) {
    throw new SourceError(`Invalid AniList id: ${input}`, 'NOT_FOUND')
  }
  return id
}
