import { coverUrl, externalPreviewUrl } from '@skald-scan/shared'

export function externalCoverProxyUrl(coverUrlValue?: string | null): string | null {
  return externalPreviewUrl(coverUrlValue)
}

export function mangaCoverUrl(mangaId: string, storedCoverUrl?: string | null): string | null {
  return coverUrl(mangaId, storedCoverUrl)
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
