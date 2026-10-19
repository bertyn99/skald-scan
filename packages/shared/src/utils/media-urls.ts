import { ImageQuality } from '../constants'

export const MEDIA_ALLOWED_WIDTHS = [400, 800, 1200] as const
export type MediaAllowedWidth = (typeof MEDIA_ALLOWED_WIDTHS)[number]

export const MEDIA_ALLOWED_QUALITIES = [60, 70, 80, 90, 100] as const
export type MediaAllowedQuality = (typeof MEDIA_ALLOWED_QUALITIES)[number]

/** 2G/3G and Save-Data on the Standard quality preset. */
export const MEDIA_SLOW_CONNECTION_QUALITY: MediaAllowedQuality = 70

export const MEDIA_ALLOWED_FORMATS = ['webp'] as const
export type MediaAllowedFormat = (typeof MEDIA_ALLOWED_FORMATS)[number]

export const MEDIA_ALLOWED_FITS = ['scale-down'] as const
export type MediaAllowedFit = (typeof MEDIA_ALLOWED_FITS)[number]

export const DEFAULT_QUALITY: MediaAllowedQuality = 80

/** Full-res page ingest encode (R2 original). Reader `?q=` is a separate on-demand transform.
 *  q74 chosen via the ingest quality eval (packages/ingest quality-eval): same perceptual
 *  band as q76 for ~6% fewer bytes; see `.tmp/ingest-quality-eval` reports. */
export const INGEST_WEBP_QUALITY = 74
export const INGEST_WEBP_METHOD = 6

export const MEDIA_QUALITY_WIDTHS: Record<ImageQuality, MediaAllowedWidth> = {
  [ImageQuality.Low]: 400,
  [ImageQuality.Standard]: 800,
  [ImageQuality.High]: 1200
}

export type MediaUrlVia = 'dashboard' | 'reader'

export type MediaQueryInput = {
  w?: MediaAllowedWidth
  q?: MediaAllowedQuality
  f?: MediaAllowedFormat
  fit?: MediaAllowedFit
}

export type PageUrlInput = MediaQueryInput & {
  mangaId: string
  chapterId: string
  page: number
  via: MediaUrlVia
}

export type AdaptivePageQualityInput = {
  mobile: boolean
  effectiveType?: string | null
  offline?: boolean
  saveData?: boolean
  /** Only Standard is auto-tuned; Low/High are explicit user choices. */
  imageQuality?: ImageQuality | null
}

const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g'])

export function isSlowPageNetwork(input: {
  effectiveType?: string | null
  saveData?: boolean
}): boolean {
  if (input.saveData) {
    return true
  }
  const effectiveType = input.effectiveType?.trim()
  return effectiveType != null && SLOW_EFFECTIVE_TYPES.has(effectiveType)
}

function toFiniteNumber(value: number | string | undefined): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function snapToAllowlist<T extends number>(requested: number, allowlist: readonly T[]): T {
  const first = allowlist[0]
  if (first == null) {
    throw new Error('Media allowlist is empty')
  }
  let best = first
  let bestDist = Math.abs(requested - best)
  for (const candidate of allowlist) {
    const dist = Math.abs(requested - candidate)
    if (dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

/** Nearest allowlisted width, optionally capped by a quality-preset max. */
export function snapMediaWidth(
  requested: number,
  maxWidth?: MediaAllowedWidth
): MediaAllowedWidth {
  const cap = maxWidth ?? MEDIA_ALLOWED_WIDTHS[MEDIA_ALLOWED_WIDTHS.length - 1]!
  const pool = MEDIA_ALLOWED_WIDTHS.filter(width => width <= cap)
  return snapToAllowlist(requested, pool.length > 0 ? pool : MEDIA_ALLOWED_WIDTHS)
}

export function snapMediaQuality(requested: number): MediaAllowedQuality {
  return snapToAllowlist(requested, MEDIA_ALLOWED_QUALITIES)
}

export type MediaImageModifiers = {
  width?: number | string
  quality?: number | string
  format?: string
  fit?: string
  maxWidth?: number | string
}

/**
 * Map Nuxt Image modifiers onto the dashboard media CDN query.
 * Default quality is omitted so cache keys stay `?w=` (not `?w=&q=80`).
 * Format/fit are omitted for the same reason — they are CDN defaults.
 */
export function applyMediaModifiers(src: string, modifiers: MediaImageModifiers): string {
  const path = src.split('?')[0] ?? src
  const requestedWidth = toFiniteNumber(modifiers.width)
  const maxWidthRaw = toFiniteNumber(modifiers.maxWidth)
  const maxWidth = maxWidthRaw != null ? snapMediaWidth(maxWidthRaw) : undefined
  const w = requestedWidth != null ? snapMediaWidth(requestedWidth, maxWidth) : undefined
  const requestedQuality = toFiniteNumber(modifiers.quality)
  const snappedQuality = requestedQuality != null
    ? snapMediaQuality(requestedQuality)
    : undefined
  const q = snappedQuality != null && snappedQuality !== DEFAULT_QUALITY
    ? snappedQuality
    : undefined
  return `${path}${mediaQuery({ w, q })}`
}

/**
 * Lower WebP encode quality when Save-Data is on or a narrow viewport reports
 * 2G/3G. Omits `q` before client snapshot, on 4G, offline reads, and non-Standard presets.
 */
export function resolveAdaptivePageQuality(
  input: AdaptivePageQualityInput
): MediaAllowedQuality | undefined {
  if (input.offline) {
    return undefined
  }
  if (input.imageQuality != null && input.imageQuality !== ImageQuality.Standard) {
    return undefined
  }
  if (input.saveData) {
    return MEDIA_SLOW_CONNECTION_QUALITY
  }
  if (!input.mobile) {
    return undefined
  }
  if (isSlowPageNetwork({ effectiveType: input.effectiveType })) {
    return MEDIA_SLOW_CONNECTION_QUALITY
  }
  return undefined
}

/**
 * Max `w=` for this chapter. Standard + slow/Save-Data drops to 400 so first
 * paint is cheaper. Offline stays on 800 to match the Cache API keys.
 * Low / High presets are never auto-tuned.
 */
export function resolveAdaptivePageWidth(
  input: AdaptivePageQualityInput
): MediaAllowedWidth {
  if (input.offline) {
    return MEDIA_QUALITY_WIDTHS[ImageQuality.Standard]
  }
  const preset = input.imageQuality ?? ImageQuality.Standard
  const presetWidth = MEDIA_QUALITY_WIDTHS[preset]
  if (preset !== ImageQuality.Standard) {
    return presetWidth
  }
  if (isSlowPageNetwork({
    effectiveType: input.effectiveType,
    saveData: input.saveData
  })) {
    return MEDIA_QUALITY_WIDTHS[ImageQuality.Low]
  }
  return presetWidth
}

const isAbsoluteMediaUrl = (value: string): boolean =>
  value.startsWith('http://')
  || value.startsWith('https://')
  || value.startsWith('//')

export function mediaQuery(input: MediaQueryInput): string {
  const params = new URLSearchParams()
  if (input.w != null) {
    params.set('w', String(input.w))
  }
  if (input.q != null) {
    params.set('q', String(input.q))
  }
  if (input.f != null) {
    params.set('f', input.f)
  }
  if (input.fit != null) {
    params.set('fit', input.fit)
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export function pageUrl(input: PageUrlInput): string {
  let path: string
  switch (input.via) {
    case 'dashboard':
      path = `/api/manga/${input.mangaId}/chapters/${input.chapterId}/pages/${input.page}`
      break
    case 'reader':
      path = `/api/pages/${input.mangaId}/${input.chapterId}/${input.page}`
      break
    default: {
      const _exhaustive: never = input.via
      throw new Error(`Unhandled media URL origin: ${String(_exhaustive)}`)
    }
  }
  return `${path}${mediaQuery(input)}`
}

export function coverPath(mangaId: string): string {
  return `/api/manga/${mangaId}/cover`
}

export function coverUrl(mangaId: string, storedCoverUrl?: string | null): string | null {
  if (!storedCoverUrl) {
    return null
  }
  return coverPath(mangaId)
}

export function externalPreviewUrl(coverUrlValue?: string | null): string | null {
  if (!coverUrlValue) {
    return null
  }

  const trimmed = coverUrlValue.trim()
  if (!trimmed || !isAbsoluteMediaUrl(trimmed)) {
    return null
  }

  return `/api/cover/external?url=${encodeURIComponent(trimmed)}`
}
