export const CHAPTER_END_PULL_THRESHOLD = 80
export const CHAPTER_END_PULL_RESISTANCE = 0.45
export const CHAPTER_END_PULL_DEADZONE = 8

export type ChapterEndPullAxis = 'x' | 'y'

export function rubberBandPull(
  distance: number,
  resistance = CHAPTER_END_PULL_RESISTANCE
): number {
  if (distance <= 0) return 0
  return distance * resistance
}

export function chapterEndPullProgress(
  visualOffset: number,
  threshold = CHAPTER_END_PULL_THRESHOLD
): number {
  if (threshold <= 0) return 0
  return Math.min(1, Math.max(0, visualOffset / threshold))
}

export function shouldCommitChapterEndPull(progress: number): boolean {
  return progress >= 1
}

export function isAtContentEnd(input: {
  scroll: number
  client: number
  scrollSize: number
}): boolean {
  return input.scroll + input.client >= input.scrollSize - 2
}

export function forwardPullDelta(input: {
  dx: number
  dy: number
  axis: ChapterEndPullAxis
}): number {
  return input.axis === 'y' ? -input.dy : -input.dx
}

export function chapterEndPullContentTransform(
  visualOffset: number,
  axis: ChapterEndPullAxis
): string | undefined {
  if (visualOffset <= 0) return undefined
  const px = visualOffset.toFixed(1)
  return axis === 'y' ? `translate3d(0, -${px}px, 0)` : `translate3d(-${px}px, 0, 0)`
}
