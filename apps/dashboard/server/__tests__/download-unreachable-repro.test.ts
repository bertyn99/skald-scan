import { describe, expect, it } from 'vitest'
import { createSources } from '@skald-scan/sources'

import {
  readRasterDimensions,
  sniffImageContentType,
  transformImageWidth
} from '../utils/image-sharp'

const RUN_LIVE = process.env.DOWNLOAD_UNREACHABLE_REPRO === '1'

describe.skipIf(!RUN_LIVE)('download unreachable repro', () => {
  it('encodes every One Piece ch.30 MangaPill page the way ingest does', async () => {
    const sources = createSources()
    const pages = await sources.pages('mangapill', '2-10030000/one-piece-chapter-30')
    expect(pages.length).toBeGreaterThan(0)

    const failures: Array<{ page: number, detail: string }> = []

    for (const [index, page] of pages.entries()) {
      const asset = await sources.fetchAsset(page.url)
      const contentType = sniffImageContentType(asset.bytes) ?? asset.contentType
      const dims = readRasterDimensions(asset.bytes, contentType)
      try {
        await transformImageWidth(asset.bytes, 800, contentType)
      } catch (error) {
        failures.push({
          page: index + 1,
          detail: [
            contentType,
            dims ? `${dims.width}×${dims.height}` : 'no-dims',
            `${asset.bytes.byteLength} bytes`,
            error instanceof Error ? `${error.name}: ${error.message}` : String(error)
          ].join(' ')
        })
      }
    }

    expect(failures, JSON.stringify(failures, null, 2)).toEqual([])
  }, 180000)
})
