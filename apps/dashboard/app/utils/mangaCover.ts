export function mangaCoverUrl(mangaId: string, coverUrl?: string | null): string | null {
  if (!coverUrl) {
    return null
  }
  return `/api/manga/${mangaId}/cover`
}

export async function uploadMangaCover(mangaId: string, file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer()
  const result = await $fetch<{ coverUrl: string }>(`/api/manga/${mangaId}/cover`, {
    method: 'POST',
    body: arrayBuffer,
    headers: {
      'Content-Type': file.type || 'image/webp'
    }
  })
  return result.coverUrl
}
