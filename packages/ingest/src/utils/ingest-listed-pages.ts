import { buildPageR2Key, type IngestEnv } from './storage.ts'
import { prefetchMap } from './prefetch-map.ts'
import { storeIngestedPage, type StoredPageImage } from './store-ingested-page.ts'

/** In-flight page fetches per Chapter (pipeline highWaterMark). */
export const PAGE_INGEST_PREFETCH = 2

export type ListedSourcePage = {
  url: string
}

export type IngestedPageRow = {
  id: string
  chapterId: string
  pageNumber: number
  imageUrl: string
  r2Key: string
  fileSize: number
  sourceId: string
}

export type FetchListedPage = (url: string) => Promise<{
  buffer: ArrayBuffer
  contentType: string
}>

/**
 * Fetch → encode/R2 for listed page URLs. Prefetches the next page image
 * while the current page is stored so CDN I/O overlaps WASM/R2.
 */
export async function ingestListedPages(input: {
  env: IngestEnv
  mangaId: string
  chapterId: string
  sourceId: string
  pages: readonly ListedSourcePage[]
  fetchPage: FetchListedPage
  onStored?: (pageNumber: number, r2Key: string) => Promise<void>
  prefetch?: number
}): Promise<IngestedPageRow[]> {
  const prefetch = input.prefetch ?? PAGE_INGEST_PREFETCH
  const listed = input.pages.map((page, index) => ({
    page,
    pageNumber: index + 1
  }))

  const fetched = prefetchMap(listed, async (item) => {
    const image = await input.fetchPage(item.page.url)
    return { ...item, image }
  }, prefetch)

  const rows: IngestedPageRow[] = []
  for await (const item of fetched) {
    const r2Key = buildPageR2Key(input.mangaId, input.chapterId, item.pageNumber)
    const stored: StoredPageImage = await storeIngestedPage(
      input.env,
      r2Key,
      item.image.buffer,
      item.image.contentType
    )
    await input.onStored?.(item.pageNumber, r2Key)
    rows.push({
      id: crypto.randomUUID(),
      chapterId: input.chapterId,
      pageNumber: item.pageNumber,
      imageUrl: item.page.url,
      r2Key,
      fileSize: stored.byteLength,
      sourceId: input.sourceId
    })
  }
  return rows
}
