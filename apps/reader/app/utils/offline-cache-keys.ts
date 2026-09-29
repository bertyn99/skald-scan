const PAGE_PATH = /\/api\/pages\/([^/?#]+)\/([^/?#]+)\/\d+/

export function pageCacheUrlChapter(url: string): { mangaId: string, chapterId: string } | null {
  const match = PAGE_PATH.exec(url)
  if (!match?.[1] || !match[2]) return null
  return { mangaId: match[1], chapterId: match[2] }
}

export function pageCacheKeysForChapter(
  urls: string[],
  mangaId: string,
  chapterId: string
): string[] {
  return urls.filter((url) => {
    const parsed = pageCacheUrlChapter(url)
    return parsed?.mangaId === mangaId && parsed.chapterId === chapterId
  })
}
