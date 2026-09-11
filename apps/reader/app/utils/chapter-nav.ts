export type ChapterNavItem = {
  id: string
  chapterNumber: number
}

export function sortChaptersAsc<T extends ChapterNavItem>(chapters: T[]): T[] {
  return [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
}

export function adjacentChapterIds(
  chapters: ChapterNavItem[],
  currentId: string
): { prevId: string | null, nextId: string | null, index: number } {
  const sorted = sortChaptersAsc(chapters)
  const index = sorted.findIndex(c => c.id === currentId)
  if (index === -1) {
    return { prevId: null, nextId: null, index: -1 }
  }

  return {
    prevId: index > 0 ? sorted[index - 1]?.id ?? null : null,
    nextId: index < sorted.length - 1 ? sorted[index + 1]?.id ?? null : null,
    index
  }
}

export function chapterPickerHref(mangaId: string, chapterId: string): string {
  return `/read/${mangaId}/${chapterId}`
}
