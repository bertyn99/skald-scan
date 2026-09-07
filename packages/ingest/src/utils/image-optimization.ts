import {
  buildVariantR2Key as sharedBuildVariantR2Key,
  DEFAULT_QUALITY,
  MEDIA_ALLOWED_FITS,
  MEDIA_ALLOWED_FORMATS,
  MEDIA_ALLOWED_QUALITIES,
  MEDIA_ALLOWED_WIDTHS,
  type MediaAllowedFit,
  type MediaAllowedFormat,
  type MediaAllowedQuality,
  type MediaAllowedWidth
} from '@skald-scan/shared'

import { mediaCachePolicy } from './media-cache-policy.ts'

export {
  DEFAULT_QUALITY,
  MEDIA_ALLOWED_FITS,
  MEDIA_ALLOWED_FORMATS,
  MEDIA_ALLOWED_QUALITIES,
  MEDIA_ALLOWED_WIDTHS
}
export type {
  MediaAllowedFit,
  MediaAllowedFormat,
  MediaAllowedQuality,
  MediaAllowedWidth
}

export type ImageFormat = MediaAllowedFormat
export type ResizeFit = MediaAllowedFit | 'contain' | 'cover' | 'crop'

export type ResizeOptions = {
  width: MediaAllowedWidth
  height?: number
  fit: MediaAllowedFit
  format: MediaAllowedFormat
  quality: MediaAllowedQuality
}

export class MediaCdnQueryError extends Error {
  readonly statusCode = 400

  constructor(message: string) {
    super(message)
    this.name = 'MediaCdnQueryError'
  }
}

export type MediaCdnQuery = {
  w?: unknown
  q?: unknown
  f?: unknown
  fit?: unknown
}

const parsePositiveInt = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value)
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export const isAllowedWidth = (w: number): w is MediaAllowedWidth =>
  (MEDIA_ALLOWED_WIDTHS as readonly number[]).includes(w)

export const isAllowedQuality = (q: number): q is MediaAllowedQuality =>
  (MEDIA_ALLOWED_QUALITIES as readonly number[]).includes(q)

/**
 * Parse IPX-style media CDN query params.
 * Returns `null` when no transform is requested (`w` omitted).
 * Throws {@link MediaCdnQueryError} for invalid / non-allowlisted values.
 */
export const parseMediaCdnQuery = (query: MediaCdnQuery): ResizeOptions | null => {
  if (query.w == null || query.w === '') {
    if (query.q != null && query.q !== '') {
      throw new MediaCdnQueryError('q requires w')
    }
    if (query.f != null && query.f !== '') {
      throw new MediaCdnQueryError('f requires w')
    }
    if (query.fit != null && query.fit !== '') {
      throw new MediaCdnQueryError('fit requires w')
    }
    return null
  }

  const width = parsePositiveInt(query.w)
  if (width == null || !isAllowedWidth(width)) {
    throw new MediaCdnQueryError(
      `w must be one of: ${MEDIA_ALLOWED_WIDTHS.join(', ')}`
    )
  }

  let quality: MediaAllowedQuality = DEFAULT_QUALITY
  if (query.q != null && query.q !== '') {
    const parsedQ = parsePositiveInt(query.q)
    if (parsedQ == null || !isAllowedQuality(parsedQ)) {
      throw new MediaCdnQueryError(
        `q must be one of: ${MEDIA_ALLOWED_QUALITIES.join(', ')}`
      )
    }
    quality = parsedQ
  }

  let format: MediaAllowedFormat = 'webp'
  if (query.f != null && query.f !== '') {
    const raw = String(query.f).toLowerCase()
    if (!(MEDIA_ALLOWED_FORMATS as readonly string[]).includes(raw)) {
      throw new MediaCdnQueryError(
        `f must be one of: ${MEDIA_ALLOWED_FORMATS.join(', ')}`
      )
    }
    format = raw as MediaAllowedFormat
  }

  let fit: MediaAllowedFit = 'scale-down'
  if (query.fit != null && query.fit !== '') {
    const raw = String(query.fit).toLowerCase()
    if (!(MEDIA_ALLOWED_FITS as readonly string[]).includes(raw)) {
      throw new MediaCdnQueryError(
        `fit must be one of: ${MEDIA_ALLOWED_FITS.join(', ')}`
      )
    }
    fit = raw as MediaAllowedFit
  }

  return { width, fit, format, quality }
}

/** @deprecated Prefer {@link parseMediaCdnQuery} — kept for callers that only pass `w`. */
export const buildResizeOptions = (w: unknown): ResizeOptions | null => {
  if (w == null) return null
  return parseMediaCdnQuery({ w })
}

/** @deprecated Use {@link isAllowedWidth}. */
export const isValidWidth = (w: unknown): w is number =>
  typeof w === 'number' && isAllowedWidth(w)

/** @deprecated Prefer allowlist rejection over clamping. */
export const clampWidth = (w: number): number => {
  if (w <= 400) return 400
  if (w <= 800) return 800
  return 1200
}

export const buildVariantR2Key = sharedBuildVariantR2Key

/**
 * Variant object key for a transform.
 * Default quality reuses ingest keys (`…_800w.webp`).
 * Non-default quality uses `…_800w_q90.webp` so caches never mix qualities.
 */
export const buildMediaVariantR2Key = (
  baseKey: string,
  width: number,
  quality: number = DEFAULT_QUALITY
): string => {
  const widthKey = sharedBuildVariantR2Key(baseKey, width)
  if (quality === DEFAULT_QUALITY) {
    return widthKey
  }
  const dotIndex = widthKey.lastIndexOf('.')
  if (dotIndex === -1) {
    return `${widthKey}_q${quality}`
  }
  return `${widthKey.slice(0, dotIndex)}_q${quality}${widthKey.slice(dotIndex)}`
}

export const imageResponseHeaders = (): Record<string, string> => ({
  'Content-Type': 'image/webp',
  'Cache-Control': mediaCachePolicy('immutable-variant').cacheControl,
  'X-Content-Type-Options': 'nosniff',
  'Content-Disposition': 'inline'
})
