function isAbsoluteCoverUrl(coverUrl: string): boolean {
  return coverUrl.startsWith('http://')
    || coverUrl.startsWith('https://')
    || coverUrl.startsWith('//')
}

export function externalCoverProxyUrl(coverUrl?: string | null): string | null {
  if (!coverUrl) {
    return null
  }

  const trimmed = coverUrl.trim()
  if (!trimmed || !isAbsoluteCoverUrl(trimmed)) {
    return null
  }

  return `/api/cover/external?url=${encodeURIComponent(trimmed)}`
}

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
