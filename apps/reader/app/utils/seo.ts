/**
 * Absolute dashboard cover URL for Open Graph / social crawlers.
 * Prefer the dashboard origin — covers are public there and avoid the reader proxy.
 */
export function absoluteMangaCoverUrl(mangaId: string, coverUrl?: string | null): string | null {
  if (!coverUrl) {
    return null
  }
  const config = useRuntimeConfig()
  const dashboardUrl = String(config.public.dashboardUrl).replace(/\/$/, '')
  return `${dashboardUrl}/api/manga/${mangaId}/cover`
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
