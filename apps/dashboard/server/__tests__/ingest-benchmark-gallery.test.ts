import { describe, expect, it } from 'vitest'

import { writeIngestBenchmarkGallery } from '../../build/ingest-benchmark-gallery'
import { runIngestStorageBenchmark } from '../utils/ingest-storage-benchmark'

const GALLERY_CHAPTERS = [
  {
    label: 'One Piece ch.1',
    sourceId: 'mangapill',
    sourceChapterId: '2-10001000/one-piece-chapter-1',
    pageLimit: 1
  },
  {
    label: 'One Piece ch.2',
    sourceId: 'mangapill',
    sourceChapterId: '2-10002000/one-piece-chapter-2',
    pageLimit: 1
  },
  {
    label: 'Psyren ch.1',
    sourceId: 'mangahere',
    sourceChapterId: 'psyren/v01/c001',
    pageLimit: 1
  },
  {
    label: 'Psyren ch.2',
    sourceId: 'mangahere',
    sourceChapterId: 'psyren/v01/c002',
    pageLimit: 1
  }
] as const

const RUN_GALLERY = process.env.INGEST_BENCHMARK_GALLERY === '1'

describe.skipIf(!RUN_GALLERY)('ingest storage visual gallery', () => {
  it('writes original + WebP variants for one page per chapter', async () => {
    const result = await runIngestStorageBenchmark({
      sourceChapters: [...GALLERY_CHAPTERS],
      profiles: [
        'original-only',
        'webp-full',
        'webp-q80-method6',
        'webp-q83-method6',
        'webp-q85-method6',
        'webp-q90-method4',
        'webp-q90-method5',
        'webp-q90-method6'
      ]
    })

    expect(result.pages).toHaveLength(4)
    const indexPath = await writeIngestBenchmarkGallery(result.pages)
    // eslint-disable-next-line no-console
    console.log(`gallery: ${indexPath}`)
    expect(indexPath.endsWith('index.html')).toBe(true)
  }, 180000)
})
