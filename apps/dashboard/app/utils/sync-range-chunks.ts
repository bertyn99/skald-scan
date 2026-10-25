/** Per HTTP request. Larger jobs are split client-side so the Worker stays under CPU. */
export const SYNC_RANGE_MAX_CHAPTERS = 50

export function chunkArray<T>(items: readonly T[], size = SYNC_RANGE_MAX_CHAPTERS): T[][] {
  if (size < 1) {
    throw new Error('chunk size must be >= 1')
  }
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

/**
 * Split a From/To chapter-number window into contiguous batches.
 * Chapter 3.5 in 1–50 stays in the first window; 51–100 is the next.
 */
export function numericRangeWindows(
  fromChapter: number,
  toChapter: number,
  size = SYNC_RANGE_MAX_CHAPTERS
): Array<{ fromChapter: number, toChapter: number }> {
  if (fromChapter > toChapter) {
    return []
  }
  const windows: Array<{ fromChapter: number, toChapter: number }> = []
  let start = fromChapter
  while (start <= toChapter) {
    const end = Math.min(start + size - 1, toChapter)
    windows.push({ fromChapter: start, toChapter: end })
    start = end + 1
  }
  return windows
}
