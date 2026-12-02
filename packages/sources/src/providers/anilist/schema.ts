// Valibot schemas for AniList GraphQL API responses.
//
// These validate only the fields the adapter reads. Unknown/extra fields from
// AniList are silently ignored. Nullable fields use `nullish()` to accept
// T | null | undefined (GraphQL null + absent key).

import {
  array,
  boolean,
  nullish,
  number,
  object,
  optional,
  string,
  union,
  literal,
  type InferOutput,
} from 'valibot'

// ─── Enums ────────────────────────────────────────────────────────────────

export const AniListMediaStatusSchema = union([
  literal('FINISHED'),
  literal('RELEASING'),
  literal('NOT_YET_RELEASED'),
  literal('CANCELLED'),
  literal('HIATUS'),
])

// ─── Nested objects ───────────────────────────────────────────────────────

export const AniListTitleSchema = object({
  romaji: nullish(string()),
  english: nullish(string()),
  native: nullish(string()),
  userPreferred: nullish(string()),
})

export const AniListCoverImageSchema = object({
  extraLarge: nullish(string()),
  large: nullish(string()),
  medium: nullish(string()),
  color: nullish(string()),
})

export const AniListDateSchema = object({
  year: nullish(number()),
  month: nullish(number()),
  day: nullish(number()),
})

export const AniListExternalLinkSchema = object({
  id: number(),
  url: string(),
  site: string(),
  type: nullish(string()),
  language: nullish(string()),
})

// ─── Media ────────────────────────────────────────────────────────────────

export const AniListMediaSchema = object({
  id: number(),
  idMal: nullish(number()),
  title: nullish(AniListTitleSchema),
  description: nullish(string()),
  status: nullish(AniListMediaStatusSchema),
  chapters: nullish(number()),
  volumes: nullish(number()),
  coverImage: nullish(AniListCoverImageSchema),
  genres: optional(array(string()), []),
  synonyms: optional(array(string()), []),
  externalLinks: optional(array(AniListExternalLinkSchema), []),
  siteUrl: nullish(string()),
  averageScore: nullish(number()),
  meanScore: nullish(number()),
  startDate: nullish(AniListDateSchema),
  endDate: nullish(AniListDateSchema),
  countryOfOrigin: nullish(string()),
  isAdult: nullish(boolean()),
  favourites: nullish(number()),
  staff: nullish(object({
    edges: optional(array(object({
      role: nullish(string()),
      node: nullish(object({
        name: nullish(object({
          full: nullish(string()),
        })),
      })),
    })), []),
  })),
})

export type AniListMedia = InferOutput<typeof AniListMediaSchema>

// ─── Response wrappers ────────────────────────────────────────────────────

export const AniListSearchResponseSchema = object({
  Page: object({
    pageInfo: object({
      total: number(),
      currentPage: number(),
      lastPage: number(),
      perPage: number(),
      hasNextPage: boolean(),
    }),
    media: array(AniListMediaSchema),
  }),
})

export const AniListMediaResponseSchema = object({
  Media: AniListMediaSchema,
})

export type AniListSearchResponse = InferOutput<typeof AniListSearchResponseSchema>
export type AniListMediaResponse = InferOutput<typeof AniListMediaResponseSchema>
