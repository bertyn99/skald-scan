import { coverUrl } from '@skald-scan/shared'

/** Site-wide OG/Twitter image. Pass width/height so Unhead does not infer them after setup. */
export const DEFAULT_OG_IMAGE = {
  url: '/ember-raven-hero-atmosphere.jpg',
  width: 1584,
  height: 672,
  type: 'image/jpeg',
  alt: 'A stone monolith carved with a glowing raven, surrounded by floating manga pages'
} as const

/**
 * Absolute dashboard cover URL for Open Graph / social crawlers.
 * Prefer the dashboard origin — covers are public there and avoid the reader proxy.
 *
 * `dashboardOrigin` must be passed in — do not call `useRuntimeConfig()` here.
 * Unhead resolves og:image after setup, where Nuxt composables are unavailable.
 */
export function absoluteMangaCoverUrl(
  mangaId: string,
  storedCoverUrl: string | null | undefined,
  dashboardOrigin: string
): string | null {
  const path = coverUrl(mangaId, storedCoverUrl)
  if (!path) {
    return null
  }
  const origin = dashboardOrigin.replace(/\/$/, '')
  return `${origin}${path}`
}

/** Truncate description for meta tags (≈155–160 chars). */
export function seoDescription(text: string | null | undefined, fallback: string): string {
  const raw = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) {
    return fallback
  }
  if (raw.length <= 160) {
    return raw
  }
  return `${raw.slice(0, 157).trimEnd()}...`
}
