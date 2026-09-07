import {
  buildMediaVariantR2Key,
  MEDIA_ALLOWED_QUALITIES,
  MEDIA_ALLOWED_WIDTHS
} from './image-optimization.ts'

/** Every `?w=` / `?q=` object key that may exist next to a page original. */
export function pageVariantR2Keys(baseKey: string): string[] {
  const keys: string[] = []
  for (const width of MEDIA_ALLOWED_WIDTHS) {
    for (const quality of MEDIA_ALLOWED_QUALITIES) {
      keys.push(buildMediaVariantR2Key(baseKey, width, quality))
    }
  }
  return keys
}
