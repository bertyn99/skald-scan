import { dashboardApi } from './dashboardApi'

export function mangaCoverUrl(mangaId: string, coverUrl?: string | null): string | null {
  if (!coverUrl) {
    return null
  }
  return dashboardApi(`/manga/${mangaId}/cover`)
}
