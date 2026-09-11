import { ReadingMode } from '@skald-scan/shared'

/**
 * Land one page before the last saved page so the reader sees a bit of
 * already-read context. Page 1 stays page 1.
 */
export function resumePage(lastPageRead: number, totalPages: number): number {
  if (!Number.isFinite(lastPageRead) || lastPageRead < 1) {
    return 1
  }

  const last = Math.floor(lastPageRead)
  if (!Number.isFinite(totalPages) || totalPages <= 0) {
    return Math.max(1, last - 1)
  }

  const clamped = Math.min(last, totalPages)
  return Math.max(1, clamped - 1)
}

export function captureScrollPosition(el: HTMLElement, horizontal: boolean): number {
  return horizontal ? el.scrollLeft : el.scrollTop
}

export function isHorizontalPagedMode(mode: ReadingMode): boolean {
  return mode === ReadingMode.RtlPaged || mode === ReadingMode.LtrPaged
}
