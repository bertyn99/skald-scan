// AniList source adapter.
//
// AniList is a metadata-only catalog: it knows titles, descriptions, genres,
// cover art, external links, but it does NOT host chapters or pages. The
// MangaSource contract still requires getMangaChapters / getChapterPages, so
// we implement them as SourceError{code:'NOT_FOUND'} throwers — that's the
// agreed "metadata-only, try the next source" signal for the orchestrator.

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
import type {
  AniListGraphQLResponse,
  AniListMedia,
  AniListMediaResponse,
  AniListPage,
  AniListMediaStatus,
} from './types'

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
function mapAniListStatus(status: AniListMediaStatus | null | undefined): MangaStatus {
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
function stripHtml(input: string | null): string | null {
  if (!input) return null
  // AniList ships <br>, <i>, <b>, etc. Replace <br> with newlines, strip the rest.
  return input
    .replace(/<br\s*\/?>(?:\n)?/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim() || null
}

/** Pick the best title from an AniList title object (english → romaji → native → userPreferred). */
function pickAniListTitle(title: AniListMedia['title']): string {
  return title?.english ?? title?.romaji ?? title?.native ?? title?.userPreferred ?? 'Unknown'
}

/** Build the per-language translations map. AniList is single-language-ish; we put EN first. */
function buildTranslations(media: AniListMedia): SourceMangaTranslations {
  const titles: Record<string, string> = {}
  const descriptions: Record<string, string> = {}
  const altTitles: Record<string, string[]> = {}

  if (media.title?.english) titles.en = media.title.english
  if (media.title?.romaji) titles['ja-ro'] = media.title.romaji
  if (media.title?.native) titles.ja = media.title.native
  if (media.synonyms?.length) {
    altTitles.en = media.synonyms.filter((s): s is string => Boolean(s))
  }

  const desc = stripHtml(media.description)
  if (desc) descriptions.en = desc

  const tags: Record<string, string[]> = {}
  if (media.genres?.length) tags.en = [...media.genres]

  return { titles, descriptions, altTitles, tags }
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

  private readonly fetchFn: typeof fetch
  private readonly endpoint: string
  private readonly timeoutMs: number

  /**
   * @param options - Optional overrides (fetch, endpoint, timeoutMs).
   */
  constructor(options: AniListSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch
    this.endpoint = options.endpoint ?? ANILIST_GRAPHQL_URL
    this.timeoutMs = options.timeoutMs ?? 15_000
  }

  /**
   * Search AniList's manga catalog via GraphQL.
   *
   * @param query - Search string (title, romaji, english, native).
   * @param options - Optional limit/offset. AniList caps perPage at 50.
   * @returns Promise of `{ data: SourceSearchResult[]; total }`.
   * @throws {SourceError} code 'UPSTREAM_ERROR' on network failure or GraphQL errors,
   *   'PARSE_ERROR' if the response shape is unexpected.
   *
   * @example
   * ```ts
   * const src = new AniListSource()
   * const { data } = await src.searchManga('Frieren', { limit: 5 })
   * ```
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
            coverImage { extraLarge large medium }
            genres
            siteUrl
          }
        }
      }`

    const response = await this.runGraphQL<AniListPage>(graphql, {
      search: query,
      perPage,
      page,
    })

    const pageData = response.data?.Page
    if (!pageData) {
      throw new SourceError('AniList search: missing Page in response', 'PARSE_ERROR')
    }

    const data = pageData.media.map((m): SourceSearchResult => ({
      id: `${ANILIST_ID_PREFIX}${m.id}`,
      title: pickAniListTitle(m.title),
      description: stripHtml(m.description),
      coverUrl: m.coverImage?.extraLarge ?? m.coverImage?.large ?? m.coverImage?.medium ?? null,
      status: mapAniListStatus(m.status),
      tags: m.genres ?? [],
    }))

    return { data, total: pageData.pageInfo.total }
  }

  /**
   * Fetch full metadata for one manga by AniList ID.
   *
   * @param mangaId - AniList media id, optionally prefixed with `anilist:`.
   * @returns Promise of `SourceManga`.
   * @throws {SourceError} code 'NOT_FOUND' if no media by that id, 'UPSTREAM_ERROR' on GraphQL errors.
   *
   * @example
   * ```ts
   * const manga = await anilist.getManga('anilist:30276')
   * console.log(manga.title) // "Pandora Hearts"
   * ```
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
          startDate { year month day }
          endDate { year month day }
        }
      }`

    const response = await this.runGraphQL<AniListMediaResponse>(graphql, { id })
    const media = response.data?.Media
    if (!media) {
      throw new SourceError(`AniList media ${id} not found`, 'NOT_FOUND')
    }

    return this.toSourceManga(media)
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
  private toSourceManga(media: AniListMedia): SourceManga {
    return {
      id: `${ANILIST_ID_PREFIX}${media.id}`,
      title: pickAniListTitle(media.title),
      description: stripHtml(media.description),
      status: mapAniListStatus(media.status),
      tags: media.genres ?? [],
      author: null,
      artist: null,
      coverUrl: media.coverImage?.extraLarge ?? media.coverImage?.large ?? media.coverImage?.medium ?? null,
      translations: buildTranslations(media),
    }
  }

  /**
   * POST a GraphQL request to AniList and unwrap errors.
   *
   * @throws {SourceError} 'UPSTREAM_ERROR' on network failure / non-2xx,
   *   'PARSE_ERROR' on bad JSON, 'RATE_LIMITED' on 429.
   */
  private async runGraphQL<T>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<AniListGraphQLResponse<T>> {
    let response: Response
    try {
      response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables }),
        signal: this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined,
      })
    } catch (err) {
      throw new SourceError(
        `AniList network error: ${err instanceof Error ? err.message : String(err)}`,
        'UPSTREAM_ERROR',
        err,
      )
    }

    if (response.status === 429) {
      throw new SourceError('AniList rate limited (429)', 'RATE_LIMITED')
    }

    if (!response.ok) {
      throw new SourceError(
        `AniList HTTP ${response.status} ${response.statusText}`,
        'UPSTREAM_ERROR',
      )
    }

    let payload: AniListGraphQLResponse<T>
    try {
      payload = (await response.json()) as AniListGraphQLResponse<T>
    } catch (err) {
      throw new SourceError('AniList returned non-JSON body', 'PARSE_ERROR', err)
    }

    if (payload.errors?.length) {
      const first = payload.errors[0]
      throw new SourceError(
        `AniList GraphQL error: ${first.message}`,
        'UPSTREAM_ERROR',
        payload.errors,
      )
    }

    return payload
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
