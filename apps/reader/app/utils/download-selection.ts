export function pendingDownloadIds(
  selectedIds: string[],
  cachedIds: Iterable<string>
): string[] {
  const cached = new Set(cachedIds)
  return selectedIds.filter(id => !cached.has(id))
}

export function undownloadedChapterIds(
  chapterIds: string[],
  cachedIds: Iterable<string>
): string[] {
  return pendingDownloadIds(chapterIds, cachedIds)
}

export function chapterIdsFromCurrent(
  orderedIds: string[],
  currentId: string | null | undefined
): string[] {
  if (!currentId) return [...orderedIds]
  const index = orderedIds.indexOf(currentId)
  if (index === -1) return [...orderedIds]
  return orderedIds.slice(index)
}
