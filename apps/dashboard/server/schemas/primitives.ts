import * as z from 'zod'

export const requiredString = (message: string) =>
  z.string({ error: message }).trim().min(1, message)

export const optionalTrimmedString = z.string().trim().optional()

/** Epoch ms from a number, numeric string, ISO datetime, or Date. */
export function epochMsFromUnknown(value: unknown): number | undefined {
  if (value == null || value === '') {
    return undefined
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isFinite(ms) ? ms : undefined
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) {
      return undefined
    }
    const asNumber = Number(trimmed)
    if (Number.isFinite(asNumber) && !trimmed.includes('T') && !trimmed.includes('-', 4)) {
      return asNumber
    }
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

export const optionalEpochMs = z.unknown().optional().transform((value, ctx): number | undefined => {
  if (value === undefined) {
    return undefined
  }
  const ms = epochMsFromUnknown(value)
  if (ms === undefined) {
    ctx.addIssue({ code: 'custom', message: 'updatedAt must be a unix timestamp' })
    return z.NEVER
  }
  return ms
})

export const nullableTrimmedString = z.union([
  z.string().trim(),
  z.null()
]).optional()

function firstQueryValue(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value
}

export function queryString() {
  return z.unknown().optional().transform((value): string | undefined => {
    if (value === undefined) {
      return undefined
    }
    const raw = firstQueryValue(value)
    if (typeof raw !== 'string') {
      return undefined
    }
    const trimmed = raw.trim()
    return trimmed.length > 0 ? trimmed : undefined
  })
}

export function requiredQueryString(message: string) {
  return z.unknown().optional().transform((value, ctx): string => {
    const raw = firstQueryValue(value)
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return raw.trim()
  })
}

export function queryInt(fallback: number) {
  return z.unknown().optional().transform((value): number => {
    if (value === undefined || value === null || value === '') {
      return fallback
    }
    const normalized = firstQueryValue(value)
    const parsed = Number.parseInt(String(normalized), 10)
    return Number.isFinite(parsed) ? parsed : fallback
  })
}

export function queryClampedInt(fallback: number, min: number, max: number) {
  return queryInt(fallback).transform(n => Math.min(Math.max(n, min), max))
}

export function queryBooleanFlag() {
  return z.unknown().optional().transform((value): boolean => {
    const raw = firstQueryValue(value)
    return raw === '1' || raw === 1 || raw === true
  })
}
