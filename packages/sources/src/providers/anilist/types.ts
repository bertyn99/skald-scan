// AniList GraphQL API response shapes.
//
// Only the fields we actually read are typed. Unknown fields are ignored
// because we parse via `as` against these interfaces (AniList's schema is
// stable for public media data; we deliberately accept the slack).

export type AniListMediaStatus = 'FINISHED' | 'RELEASING' | 'NOT_YET_RELEASED' | 'CANCELLED' | 'HIATUS'

export interface AniListTitle {
  romaji: string | null
  english: string | null
  native: string | null
  userPreferred: string | null
}

export interface AniListCoverImage {
  extraLarge: string | null
  large: string | null
  medium: string | null
  color: string | null
}

export interface AniListExternalLink {
  id: number
  url: string
  site: string
  type: string | null
  language: string | null
}

export interface AniListMedia {
  id: number
  idMal: number | null
  title: AniListTitle | null
  description: string | null
  status: AniListMediaStatus | null
  chapters: number | null
  volumes: number | null
  coverImage: AniListCoverImage | null
  genres: string[]
  synonyms: string[]
  externalLinks: AniListExternalLink[]
  siteUrl: string | null
  averageScore: number | null
  meanScore: number | null
  startDate: { year: number | null; month: number | null; day: number | null } | null
  endDate: { year: number | null; month: number | null; day: number | null } | null
}

export interface AniListPage {
  Page: {
    pageInfo: { total: number; currentPage: number; lastPage: number; perPage: number; hasNextPage: boolean }
    media: AniListMedia[]
  }
}

export interface AniListMediaResponse {
  Media: AniListMedia
}

export interface AniListGraphQLError {
  message: string
  status?: number
  locations?: { line: number; column: number }[]
}

export interface AniListGraphQLResponse<T> {
  data?: T
  errors?: AniListGraphQLError[]
}
