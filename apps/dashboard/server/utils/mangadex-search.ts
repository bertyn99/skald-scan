import type { SourceSearchResult } from '@skald-scan/sources'

export interface MangaDexSearchItem {
  id: string
  title: string
  description: string | null
  coverUrl: string | null
  author: string | null
  status: string | null
  tags: string[]
}

export function mapMangaDexSearchResults(
  results: SourceSearchResult[]
): MangaDexSearchItem[] {
  return results.map(entry => ({
    id: entry.id,
    title: entry.title,
    description: entry.description,
    coverUrl: entry.coverUrl,
    author: entry.author ?? null,
    status: entry.status,
    tags: entry.tags
  }))
}
