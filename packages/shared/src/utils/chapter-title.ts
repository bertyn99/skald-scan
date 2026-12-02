/**
 * Canonical chapter title formatting.
 *
 * Providers return inconsistent labels (`Ch.001`, `Chapter 1`, `chapter_005`,
 * bare `1`). We normalize to `Chapter {n}` and keep a distinct subtitle when
 * the provider supplies a real name (`Chapter 1: The Beginning`).
 */

/** Stable decimal/integer string for chapter numbers (no zero-padding). */
export function formatChapterNumber(chapterNumber: number): string {
  if (!Number.isFinite(chapterNumber)) return '0'
  // Avoid "1.0" / floating noise while keeping "5.5".
  return Number.isInteger(chapterNumber)
    ? String(chapterNumber)
    : String(Number.parseFloat(chapterNumber.toFixed(4)))
}

const CHAPTER_LABEL_PREFIX
  = /^(?:(?:ch(?:apter)?|c)[\s._-]*0*(\d+(?:\.\d+)?)\s*|0*(\d+(?:\.\d+)?)\s*(?=[:\-–—]))/i

const CHAPTER_LABEL_ONLY
  = /^(?:ch(?:apter)?|c)?[\s._-]*0*\d+(?:\.\d+)?$/i

/**
 * Normalize a chapter title for storage and display.
 *
 * @param chapterNumber - Canonical chapter number from the source adapter.
 * @param rawTitle - Provider title (may be null / a redundant label).
 */
export function normalizeChapterTitle(
  chapterNumber: number,
  rawTitle?: string | null
): string {
  const num = formatChapterNumber(chapterNumber)
  const canonical = `Chapter ${num}`
  const title = rawTitle?.trim()

  if (!title) return canonical

  // Pure labels: "Ch.001", "Chapter 1", "c005", "1", "001"
  if (CHAPTER_LABEL_ONLY.test(title)) {
    return canonical
  }

  // "Chapter 1: Foo" / "Ch.001 - Foo" → keep Foo as subtitle
  const stripped = title.replace(CHAPTER_LABEL_PREFIX, '').replace(/^[:\-–—.]\s*/, '').trim()
  if (stripped && stripped.toLowerCase() !== title.toLowerCase()) {
    return `${canonical}: ${stripped}`
  }

  // Distinct name without a chapter prefix — keep it, prefixed for consistency.
  if (!CHAPTER_LABEL_PREFIX.test(title) && !/^\d+(?:\.\d+)?$/.test(title)) {
    return `${canonical}: ${title}`
  }

  return canonical
}
