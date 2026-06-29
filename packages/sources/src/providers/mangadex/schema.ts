// Valibot schemas for MangaDex REST API responses.
//
// These validate the top-level structural integrity of MangaDex responses:
// result field, response type, data array/object presence, pagination fields.
// Inner attribute validation uses `unknown()` for nested fields because
// MangaDex's schema is large and stable — we validate the shape the code
// actually depends on and trust the rest.
//
// The existing TypeScript interfaces in types.ts remain the source of truth
// for compile-time types. These schemas add runtime validation to catch
// upstream API drift early.

import {
  array,
  literal,
  number,
  object,
  optional,
  string,
  union,
  safeParse,
  unknown,
  type GenericSchema,
} from 'valibot'

// ─── Base response shape ──────────────────────────────────────────────────

const ResultSchema = union([literal('ok'), literal('error')])

// ─── Collection (search/list) response ────────────────────────────────────

export const SearchResponseSchema = object({
  result: ResultSchema,
  response: optional(literal('collection')),
  data: array(unknown()),
  total: number(),
  limit: optional(number()),
  offset: optional(number()),
})

// ─── Single entity response ───────────────────────────────────────────────

export const EntityResponseSchema = object({
  result: ResultSchema,
  response: optional(literal('entity')),
  data: unknown(),
})

// ─── At-home server response (chapter pages) ─────────────────────────────

export const AtHomeResponseSchema = object({
  result: ResultSchema,
  baseUrl: string(),
  chapter: object({
    hash: optional(string()),
    dataHash: optional(string()),
    data: array(string()),
    dataSaver: array(string()),
  }),
})

// ─── Error response ───────────────────────────────────────────────────────

export const ErrorResponseSchema = object({
  result: literal('error'),
  errors: array(object({
    id: optional(string()),
    status: optional(number()),
    title: optional(string()),
    detail: optional(string()),
    context: optional(string()),
  })),
})

// ─── Validation helper ────────────────────────────────────────────────────

/**
 * Validate a MangaDex response against a schema. Returns the validated data
 * typed as `T`, or throws an Error on validation failure.
 *
 * The cast to `T` is safe because the schema validated the structural
 * integrity — inner fields that use `unknown()` are trusted based on
 * MangaDex's stable API contract.
 */
export function validateMangaDexResponse<T>(
  raw: unknown,
  schema: GenericSchema,
  label: string,
): T {
  const result = safeParse(schema, raw)
  if (!result.success) {
    throw new Error(`MangaDex ${label}: invalid response structure`)
  }
  return raw as T
}
