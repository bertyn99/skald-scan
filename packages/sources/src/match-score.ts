import type { SourceManga, SourceSearchResult } from './types'

/**
 * Entity-resolution scoring for product Fallback.
 *
 * Distinct from {@link SourceOrchestrator}: the orchestrator is first-hit
 * (try FULL sources in priority order until one returns usable chapters).
 * This module scores remote search hits against a catalog Manga so Fallback
 * can High auto-link or Mid-queue for admin review.
 *
 * `foldMatchKey` matches `@skald-scan/shared` `normalizeMatchKey` so catalog
 * `canonical_match_key` rows and Fallback identity use the same fold. Sources
 * stays standalone (no runtime dep on shared); drift is locked by test.
 */

export type FallbackTier = 'high' | 'mid' | 'low'
export type DescriptionSource = 'search' | 'detail' | 'missing'

export interface LocalInventory {
  titles: string[]
  descriptions: string[]
  matchKeys: Set<string>
  /** Primary library description for UI display */
  displayDescription: string | null
}

export interface FallbackCandidateInput {
  sourceId: string
  sourceName?: string | null
  sourceMangaId: string
  title: string
  description: string | null
  coverUrl: string | null
  chapterCount?: number | null
  localeTitles?: Record<string, string>
  translations?: SourceManga['translations']
  descriptionSource: DescriptionSource
}

export interface FallbackScoreResult {
  combined: number
  titleScore: number
  descriptionScore: number
  tier: FallbackTier
  exactKeyMatch: boolean
  reason: string
}

export interface FallbackCandidatePayload {
  sourceId: string
  sourceName: string
  sourceMangaId: string
  title: string
  description: string | null
  descriptionSource: DescriptionSource
  coverUrl: string | null
  chapterCount: number | null
  score: number
  titleScore: number
  descriptionScore: number
  tier: FallbackTier
  reason: string
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with',
  'by', 'from', 'is', 'was', 'are', 'were', 'be', 'been', 'as', 'that', 'this',
  'it', 'he', 'she', 'they', 'his', 'her', 'their'
])

const PART_NUMBER_RE = /\b(?:part|arc|season)\s*(\d+)\b/i
const JP_PART_NUMBER_RE = /第\s*(\d+)\s*部/
const FORMAT_PATTERNS: Array<{ format: string, pattern: RegExp }> = [
  { format: 'novel', pattern: /\b(?:light\s*)?novel\b/i },
  { format: 'fanbook', pattern: /\bfanbook\b/i },
  { format: 'anthology', pattern: /\banthology\b/i },
  { format: 'spinoff', pattern: /\bspin[\s-]?off\b/i }
]

export interface TitleEdition {
  part: number | null
  formats: Set<string>
}

/** Pull Part/arc numbers and format markers (novel, fanbook, …) out of titles. */
export function extractTitleEdition(titles: string[]): TitleEdition {
  let part: number | null = null
  const formats = new Set<string>()

  for (const title of titles) {
    const trimmed = title.trim()
    if (!trimmed) continue

    for (const { format, pattern } of FORMAT_PATTERNS) {
      if (pattern.test(trimmed)) formats.add(format)
    }

    if (part != null) continue
    const match = trimmed.match(PART_NUMBER_RE) ?? trimmed.match(JP_PART_NUMBER_RE)
    if (match) {
      const parsed = Number.parseInt(match[1] ?? '', 10)
      if (Number.isFinite(parsed)) part = parsed
    }
  }

  return { part, formats }
}

/**
 * Series-only search string: drop Part N / Official / Novel so franchise
 * listings (WeebCentral Part 4 next to Part 1) still appear in search.
 */
export function coreSearchTitle(title: string): string | null {
  const stripped = title
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:part|arc|season|volume|vol)\s*\d+\b/gi, ' ')
    .replace(/\blight\s*novel\b/gi, ' ')
    .replace(/\b(?:official|unofficial|novel|fanbook|anthology)\b/gi, ' ')
    .replace(/[:\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return stripped.length > 0 ? stripped : null
}

function conflictingFormat(local: Set<string>, remote: Set<string>): string | null {
  for (const format of remote) {
    if (!local.has(format)) return format
  }
  return null
}

/**
 * Fold a title into the same key stored on `manga.canonical_match_key`.
 * Must stay identical to `@skald-scan/shared` `normalizeMatchKey`.
 */
export function foldMatchKey(title: string | null | undefined): string | null {
  if (!title) return null

  const normalized = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\b(?:volume|vol\.?|edition|unofficial|official)\s*\d*\b/gi, '')
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .trim()

  return normalized.length > 0 ? normalized : null
}

function tokenize(text: string): Set<string> {
  const normalized = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, ' ')
    .split(/\s+/)
    .filter(token => (token.length > 1 || /^\d+$/.test(token)) && !STOPWORDS.has(token))
  return new Set(normalized)
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const token of a) {
    if (b.has(token)) intersection++
  }
  const union = a.size + b.size - intersection
  return union > 0 ? intersection / union : 0
}

function bigrams(value: string): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i < value.length - 1; i++) {
    set.add(value.slice(i, i + 2))
  }
  return set
}

/** Dice coefficient on character bigrams of folded match keys. */
export function foldedStringSim(a: string, b: string): number {
  const foldedA = foldMatchKey(a) ?? ''
  const foldedB = foldMatchKey(b) ?? ''
  if (!foldedA || !foldedB) return 0
  if (foldedA === foldedB) return 1
  if (foldedA.length < 2 || foldedB.length < 2) {
    return foldedA.includes(foldedB) || foldedB.includes(foldedA) ? 0.8 : 0
  }
  return jaccard(bigrams(foldedA), bigrams(foldedB))
}

export function collectTitleTexts(input: {
  title: string
  localeTitles?: Record<string, string>
  translations?: SourceManga['translations']
}): string[] {
  const out = new Set<string>()
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (trimmed) out.add(trimmed)
  }

  add(input.title)
  if (input.localeTitles) {
    for (const value of Object.values(input.localeTitles)) add(value)
  }
  if (input.translations?.titles) {
    for (const value of Object.values(input.translations.titles)) add(value)
  }
  if (input.translations?.altTitles) {
    for (const alts of Object.values(input.translations.altTitles)) {
      for (const value of alts) add(value)
    }
  }

  return [...out]
}

export function collectDescriptionTexts(
  description: string | null,
  translations?: SourceManga['translations']
): string[] {
  const out = new Set<string>()
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (trimmed) out.add(trimmed)
  }

  add(description)
  if (translations?.descriptions) {
    for (const value of Object.values(translations.descriptions)) add(value)
  }

  return [...out]
}

export function pickDisplayDescription(
  description: string | null,
  translations?: SourceManga['translations']
): string | null {
  const texts = collectDescriptionTexts(description, translations)
  return texts[0] ?? null
}

export function buildLocalInventory(data: {
  title: string | null
  description: string | null
  canonicalOriginalTitle?: string | null
  translationTitles?: Array<{ title: string | null, altTitles?: string | null }>
  translationDescriptions?: Array<string | null>
  sourceTitles?: string[]
}): LocalInventory {
  const titles: string[] = []
  const addTitle = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (trimmed && !titles.includes(trimmed)) titles.push(trimmed)
  }

  addTitle(data.title)
  addTitle(data.canonicalOriginalTitle)
  for (const row of data.translationTitles ?? []) {
    addTitle(row.title)
    if (row.altTitles) {
      try {
        const parsed = JSON.parse(row.altTitles) as unknown
        if (Array.isArray(parsed)) {
          for (const alt of parsed) {
            if (typeof alt === 'string') addTitle(alt)
          }
        }
      } catch {
        // ignore malformed alt_titles JSON
      }
    }
  }
  for (const value of data.sourceTitles ?? []) addTitle(value)

  const descriptions: string[] = []
  const addDescription = (value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (trimmed && !descriptions.includes(trimmed)) descriptions.push(trimmed)
  }

  addDescription(data.description)
  for (const value of data.translationDescriptions ?? []) addDescription(value)

  const matchKeys = new Set<string>()
  for (const title of titles) {
    const key = foldMatchKey(title)
    if (key) matchKeys.add(key)
  }

  return {
    titles,
    descriptions,
    matchKeys,
    displayDescription: descriptions[0] ?? null
  }
}

function bestTitleScore(localTitles: string[], remoteTitles: string[]): number {
  let best = 0
  for (const local of localTitles) {
    for (const remote of remoteTitles) {
      const tokenScore = jaccard(tokenize(local), tokenize(remote))
      const stringScore = foldedStringSim(local, remote)
      best = Math.max(best, tokenScore, stringScore)
    }
  }
  return best
}

function bestDescriptionScore(localDescriptions: string[], remoteDescriptions: string[]): number {
  let best = 0
  for (const local of localDescriptions) {
    for (const remote of remoteDescriptions) {
      best = Math.max(best, jaccard(tokenize(local), tokenize(remote)))
    }
  }
  return best
}

export function scoreFallbackCandidate(
  local: LocalInventory,
  input: FallbackCandidateInput
): FallbackScoreResult {
  const remoteTitles = collectTitleTexts(input)
  const remoteDescriptions = collectDescriptionTexts(input.description, input.translations)

  let exactKeyMatch = false
  for (const remoteTitle of remoteTitles) {
    const key = foldMatchKey(remoteTitle)
    if (key && local.matchKeys.has(key)) {
      exactKeyMatch = true
      break
    }
  }

  const titleScore = bestTitleScore(local.titles, remoteTitles)
  const descriptionScore = bestDescriptionScore(local.descriptions, remoteDescriptions)
  const combined = 0.7 * titleScore + 0.3 * descriptionScore
  const localEdition = extractTitleEdition(local.titles)
  const remoteEdition = extractTitleEdition(remoteTitles)

  if (
    localEdition.part != null
    && remoteEdition.part != null
    && localEdition.part !== remoteEdition.part
  ) {
    return {
      combined,
      titleScore,
      descriptionScore,
      tier: 'low',
      exactKeyMatch: false,
      reason: `part mismatch (local ${localEdition.part} vs remote ${remoteEdition.part})`
    }
  }

  const formatClash = conflictingFormat(localEdition.formats, remoteEdition.formats)
  if (formatClash) {
    return {
      combined,
      titleScore,
      descriptionScore,
      tier: 'low',
      exactKeyMatch: false,
      reason: `format mismatch (${formatClash})`
    }
  }

  if (exactKeyMatch) {
    return {
      combined,
      titleScore,
      descriptionScore,
      tier: 'high',
      exactKeyMatch: true,
      reason: 'exact match-key'
    }
  }

  if (combined >= 0.55 || titleScore >= 0.45) {
    return {
      combined,
      titleScore,
      descriptionScore,
      tier: 'mid',
      exactKeyMatch: false,
      reason: titleScore >= 0.45
        ? `title similarity ${titleScore.toFixed(2)}`
        : `combined score ${combined.toFixed(2)}`
    }
  }

  return {
    combined,
    titleScore,
    descriptionScore,
    tier: 'low',
    exactKeyMatch: false,
    reason: `below threshold (combined ${combined.toFixed(2)})`
  }
}

export function toCandidatePayload(
  input: FallbackCandidateInput,
  score: FallbackScoreResult
): FallbackCandidatePayload {
  return {
    sourceId: input.sourceId,
    sourceName: input.sourceName?.trim() || input.sourceId,
    sourceMangaId: input.sourceMangaId,
    title: input.title,
    description: pickDisplayDescription(input.description, input.translations),
    descriptionSource: input.descriptionSource,
    coverUrl: input.coverUrl,
    chapterCount: input.chapterCount ?? null,
    score: score.combined,
    titleScore: score.titleScore,
    descriptionScore: score.descriptionScore,
    tier: score.tier,
    reason: score.reason
  }
}

export function candidateFromSearch(
  sourceId: string,
  result: SourceSearchResult,
  sourceName?: string | null
): FallbackCandidateInput {
  return {
    sourceId,
    sourceName: sourceName ?? null,
    sourceMangaId: result.id,
    title: result.title,
    description: result.description,
    coverUrl: result.coverUrl,
    chapterCount: result.chapterCount ?? null,
    localeTitles: result.localeTitles,
    descriptionSource: result.description ? 'search' : 'missing'
  }
}
