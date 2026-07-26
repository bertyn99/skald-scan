import type { SourceId } from '../constants'
import { ContentRating, OriginFormat, ReadingMode } from '../constants'

export type SourcePopularitySignal = {
  kind: 'follows' | 'favourites' | 'likes' | 'views' | 'bookmarks' | 'rating'
  value: number
  unit?: string
}

export type SourcePopularity = {
  signals: SourcePopularitySignal[]
  tier?: 'top10' | 'top100' | 'top500'
}

const LOG_ANCHORS: Partial<Record<string, Record<string, number>>> = {
  mangadex: { follows: 80_000 },
  anilist: { favourites: 25_000 },
  comix: { follows: 40_000 },
  comick: { follows: 20_000 }
}

function signalValue(popularity: SourcePopularity | undefined, kind: SourcePopularitySignal['kind']): number {
  if (!popularity?.signals?.length) return 0
  const signal = popularity.signals.find(s => s.kind === kind)
  return signal?.value ?? 0
}

/** Normalize upstream popularity signals to a 0–1 seed score. */
export function normalizeSourceSeed(sourceId: string, popularity?: SourcePopularity): number {
  if (!popularity?.signals?.length && !popularity?.tier) return 0

  if (popularity.tier) {
    switch (popularity.tier) {
      case 'top10': return 0.95
      case 'top100': return 0.75
      case 'top500': return 0.5
      default: {
        const _exhaustive: never = popularity.tier
        return _exhaustive
      }
    }
  }

  const anchors = LOG_ANCHORS[sourceId]
  if (!anchors) return 0

  let best = 0
  for (const [kind, anchor] of Object.entries(anchors)) {
    const value = signalValue(popularity, kind as SourcePopularitySignal['kind'])
    if (value <= 0 || anchor <= 0) continue
    const normalized = Math.log1p(value) / Math.log1p(anchor)
    best = Math.max(best, Math.min(1, normalized))
  }
  return Math.round(best * 1e6) / 1e6
}

export function normalizeOriginalLang(lang: string | null | undefined): 'ja' | 'ko' | 'zh' | null {
  if (!lang) return null
  const base = lang.toLowerCase().split('-')[0]
  if (base === 'ja' || base === 'ko' || base === 'zh') return base
  return null
}

export function originFormatFromLang(lang: string | null | undefined): OriginFormat | null {
  const normalized = normalizeOriginalLang(lang)
  switch (normalized) {
    case 'ja': return OriginFormat.Manga
    case 'ko': return OriginFormat.Manhwa
    case 'zh': return OriginFormat.Manhua
    default: return null
  }
}

const SEVERITY_ORDER: ContentRating[] = [
  ContentRating.General,
  ContentRating.Suggestive,
  ContentRating.Mature,
  ContentRating.Adult
]

export function maxContentRating(a: ContentRating, b: ContentRating): ContentRating {
  return SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b
}

export function mapSourceContentRating(
  rating?: 'safe' | 'suggestive' | 'erotica' | 'pornographic' | 'mature' | null
): ContentRating {
  switch (rating) {
    case 'suggestive': return ContentRating.Suggestive
    case 'erotica':
    case 'mature': return ContentRating.Mature
    case 'pornographic': return ContentRating.Adult
    case 'safe':
    default: return ContentRating.General
  }
}

export function suggestedReadingModeFromFormat(
  originFormat: OriginFormat | null | undefined,
  isWebtoon: boolean,
  canonicalOriginalLang: string | null | undefined
): ReadingMode | null {
  if (isWebtoon) return ReadingMode.ContinuousVertical
  switch (originFormat) {
    case OriginFormat.Manga: return ReadingMode.RtlPaged
    case OriginFormat.Manhwa:
    case OriginFormat.Manhua: return ReadingMode.LtrPaged
    default: {
      const lang = normalizeOriginalLang(canonicalOriginalLang)
      if (lang === 'ja') return ReadingMode.RtlPaged
      if (lang === 'ko' || lang === 'zh') return ReadingMode.LtrPaged
      return null
    }
  }
}

export type { SourceId }
