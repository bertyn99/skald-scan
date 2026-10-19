import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { writeIngestBenchmarkGallery } from '../../build/ingest-benchmark-gallery'
import type { IngestBenchmarkPageResult } from '../utils/ingest-storage-benchmark'

describe('writeIngestBenchmarkGallery', () => {
  it('prints SSIM and PSNR when a profile has full-reference scores', async () => {
    const outputDir = await mkdtemp(join(tmpdir(), 'ingest-gallery-'))
    const pages: IngestBenchmarkPageResult[] = [{
      pageNumber: 1,
      sourceUrl: 'https://example.test/page.png',
      sourceBytes: 2048,
      sourceContentType: 'image/png',
      profiles: [{
        profileId: 'webp-q76-method6',
        label: 'WebP full-res q76 method 6',
        artifacts: [{
          suffix: 'full.webp',
          contentType: 'image/webp',
          bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer
        }],
        totalBytes: 4,
        quality: {
          psnr: 41.25,
          ssim: 0.9876,
          ssimulacra2: 72.4
        }
      }]
    }]

    try {
      const indexPath = await writeIngestBenchmarkGallery(
        pages,
        outputDir,
        ['webp-q76-method6']
      )
      const html = await readFile(indexPath, 'utf8')
      expect(html).toContain('SSIM 0.9876')
      expect(html).toContain('PSNR 41.3 dB')
      expect(html).toContain('SSIMULACRA2 72.4')
    } finally {
      await rm(outputDir, { recursive: true, force: true })
    }
  })
})
