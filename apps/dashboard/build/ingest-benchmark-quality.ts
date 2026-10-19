import { scoreEncodedImage } from '@skald-scan/ingest/quality-eval'

import type { IngestBenchmarkPageResult } from '../server/utils/ingest-storage-benchmark'

export async function attachIngestBenchmarkQuality(
  pages: IngestBenchmarkPageResult[],
  skipSsimulacra2 = false
): Promise<IngestBenchmarkPageResult[]> {
  for (const page of pages) {
    const reference = page.profiles.find(profile => profile.profileId === 'original-only')?.artifacts[0]
    if (!reference) {
      continue
    }

    for (const profile of page.profiles) {
      if (profile.profileId === 'original-only') {
        continue
      }
      const artifact = profile.artifacts.find(item => item.contentType === 'image/webp')
        ?? profile.artifacts[0]
      if (!artifact) {
        continue
      }
      profile.quality = await scoreEncodedImage(
        reference.bytes,
        reference.contentType,
        artifact.bytes,
        artifact.contentType,
        skipSsimulacra2
      )
    }
  }

  return pages
}
