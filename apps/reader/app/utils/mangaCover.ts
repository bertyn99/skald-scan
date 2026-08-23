import { coverUrl } from '@skald-scan/shared'

import { dashboardApi } from './dashboardApi'

export function mangaCoverUrl(mangaId: string, storedCoverUrl?: string | null): string | null {
  const path = coverUrl(mangaId, storedCoverUrl)
  return path ? dashboardApi(path) : null
}
