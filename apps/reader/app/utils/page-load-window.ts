/** Default in-chapter fetch window: 1 page behind, current, 2 ahead. */
export const PAGE_LOAD_BEHIND = 1
export const PAGE_LOAD_AHEAD = 2
export const PAGE_LOAD_AHEAD_SAVER = 1
export const NEXT_CHAPTER_PRELOAD_REMAINING = 5
/** Warm the start of the next chapter in the HTTP cache. Never treat this as an offline download. */
export const NEXT_CHAPTER_PREFETCH_PAGES = 2

export function pageLoadWindow(input: {
  currentPage: number
  totalPages: number
  saveData?: boolean
  slow?: boolean
}): { from: number, to: number } {
  const total = Math.max(0, Math.floor(input.totalPages))
  if (total === 0) {
    return { from: 0, to: 0 }
  }

  const current = Math.min(Math.max(1, Math.floor(input.currentPage) || 1), total)
  const saver = Boolean(input.saveData || input.slow)
  const behind = saver ? 0 : PAGE_LOAD_BEHIND
  const ahead = saver ? PAGE_LOAD_AHEAD_SAVER : PAGE_LOAD_AHEAD

  return {
    from: Math.max(1, current - behind),
    to: Math.min(total, current + ahead)
  }
}

export function shouldLoadPage(
  page: number,
  currentPage: number,
  totalPages: number,
  saveData = false
): boolean {
  const { from, to } = pageLoadWindow({ currentPage, totalPages, saveData })
  return page >= from && page <= to
}

export function shouldPreloadNextChapter(currentPage: number, totalPages: number): boolean {
  if (totalPages <= 0) return false
  return currentPage >= Math.max(1, totalPages - NEXT_CHAPTER_PRELOAD_REMAINING + 1)
}
