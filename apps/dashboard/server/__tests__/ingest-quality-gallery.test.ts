import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { writeIngestBenchmarkGallery } from '../../build/ingest-benchmark-gallery'
import { runIngestStorageBenchmark } from '../utils/ingest-storage-benchmark'
import { normalizeIngestStorageProfile } from '../utils/ingest-storage-profile'

const PAGE_LIMIT = 4
const OUTPUT_DIR = join(import.meta.dirname, '../../.tmp/ingest-q75-q78-q80')

const SOURCE_CHAPTERS = [
  {
    label: 'mangapill / One Piece ch.1 (heaviest)',
    sourceId: 'mangapill',
    sourceChapterId: '2-10001000/one-piece-chapter-1',
    pageLimit: PAGE_LIMIT
  },
  {
    label: 'mangahere / Star-Fostered ch.31 (heaviest)',
    sourceId: 'mangahere',
    sourceChapterId: 'star_fostered_swordmaster/c031',
    pageLimit: PAGE_LIMIT
  },
  {
    label: 'weebcentral / Eleceed ch.107 (heaviest)',
    sourceId: 'weebcentral',
    sourceChapterId: '01J76XZ1QDFRDC0P7P0ETJA6FT',
    pageLimit: PAGE_LIMIT
  }
] as const

const PROFILE_ORDER = [
  'original-only',
  'webp-q75-method6',
  'webp-q78-method6',
  'webp-q80-method6'
] as const

const RUN_GALLERY = process.env.INGEST_QUALITY_GALLERY === '1'

describe.skipIf(!RUN_GALLERY)('ingest quality visual gallery', () => {
  it('writes pages 1-4 for q75/q78/q80 compare', async () => {
    const customProfiles = [75, 78].map(quality => normalizeIngestStorageProfile({
      id: `webp-q${quality}-method6`,
      label: `WebP q${quality} method 6`,
      description: `Visual compare q${quality} method 6`,
      storeOriginal: false,
      variantWidths: [],
      reencodeOriginalAsWebp: true,
      quality,
      method: 6
    }))

    const result = await runIngestStorageBenchmark({
      sourceChapters: [...SOURCE_CHAPTERS],
      profiles: ['original-only', 'webp-q80-method6'],
      customProfiles
    })

    expect(result.pages).toHaveLength(SOURCE_CHAPTERS.length * PAGE_LIMIT)

    // Live-only: keep @skald-scan/ingest (jSquash WASM) out of the dashboard unit-test graph.
    const { attachIngestBenchmarkQuality } = await import('../../build/ingest-benchmark-quality')
    await attachIngestBenchmarkQuality(result.pages)

    const indexPath = await writeIngestBenchmarkGallery(
      result.pages,
      OUTPUT_DIR,
      PROFILE_ORDER
    )

    await mkdir(OUTPUT_DIR, { recursive: true })
    await writeFile(join(OUTPUT_DIR, 'README.txt'), [
      'Open index.html in a browser.',
      `Path: ${indexPath}`,
      `Pages: ${result.pages.length}`,
      'Profiles: original, q75 m6, q78 m6, q80 m6',
      'Captions include SSIM / PSNR (and SSIMULACRA2 if the binary is on PATH).',
      '',
      'Serve locally:',
      '  cd apps/dashboard/.tmp/ingest-q75-q78-q80 && python3 -m http.server 8766',
      '  open http://localhost:8766/'
    ].join('\n'))

    // eslint-disable-next-line no-console
    console.log(`gallery: file://${indexPath}`)
    expect(indexPath.endsWith('index.html')).toBe(true)
  }, 600000)
})
