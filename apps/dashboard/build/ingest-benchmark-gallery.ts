import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { IngestBenchmarkPageResult } from '../server/utils/ingest-storage-benchmark'
import type { IngestFullReferenceScore } from '../server/utils/ingest-storage-profile'

const VISUAL_PROFILE_ORDER = [
  'original-only',
  'webp-full',
  'webp-q80-method6',
  'webp-q83-method6',
  'webp-q85-method6',
  'webp-q90-method4',
  'webp-q90-method5',
  'webp-q90-method6'
] as const

export function defaultIngestGalleryDir(): string {
  return join(import.meta.dirname, '..', '.tmp', 'ingest-benchmark')
}

export async function writeIngestBenchmarkGallery(
  pages: IngestBenchmarkPageResult[],
  outputDir = defaultIngestGalleryDir(),
  profileOrder: readonly string[] = [...VISUAL_PROFILE_ORDER]
): Promise<string> {
  await mkdir(outputDir, { recursive: true })
  const imagesDir = join(outputDir, 'images')
  await mkdir(imagesDir, { recursive: true })

  const pageBlocks: string[] = []

  for (const page of pages) {
    const chapterSlug = slug(page.chapterLabel ?? 'page')
    const cards: string[] = []

    for (const profileId of profileOrder) {
      const profile = page.profiles.find(item => item.profileId === profileId)
      const artifact = profile?.artifacts[0]
      if (!artifact) {
        continue
      }

      const fileName = `${chapterSlug}-p${String(page.pageNumber).padStart(3, '0')}-${profileId}.${extensionForSuffix(artifact.suffix)}`
      await writeFile(join(imagesDir, fileName), Buffer.from(artifact.bytes))

      cards.push(`
        <figure>
          <a href="images/${escapeAttr(fileName)}" target="_blank" rel="noreferrer">
            <img src="images/${escapeAttr(fileName)}" alt="${escapeHtml(profile.label)}" />
          </a>
          <figcaption>
            <strong>${escapeHtml(profile.label)}</strong>
            <span>${formatBytes(artifact.bytes.byteLength)}</span>
            ${formatQuality(profile.quality)}
          </figcaption>
        </figure>`)
    }

    pageBlocks.push(`
      <section>
        <h2>${escapeHtml(page.chapterLabel ?? 'Page')} · p${page.pageNumber} · source ${formatBytes(page.sourceBytes)}</h2>
        <div class="grid">${cards.join('')}</div>
      </section>`)
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Ingest WebP visual compare</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #111; color: #eee; }
    h1, h2 { font-weight: 600; }
    h1 { margin: 1.5rem 1.25rem 0.5rem; font-size: 1.25rem; }
    p.hint { margin: 0 1.25rem 1.5rem; color: #aaa; max-width: 72ch; }
    section { padding: 0 1.25rem 2rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1rem; }
    figure { margin: 0; background: #1c1c1c; border: 1px solid #333; border-radius: 8px; overflow: hidden; }
    img { display: block; width: 100%; height: 420px; object-fit: contain; background: #000; }
    figcaption { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.6rem 0.75rem; font-size: 0.85rem; }
    figcaption span { color: #9ad; }
  </style>
</head>
<body>
  <h1>Original vs WebP encodes</h1>
  <p class="hint">Click any image for full resolution. Compare line art, screentones, and JPEG ringing — not just file size. Production ingest is q74 method 6.</p>
  ${pageBlocks.join('')}
</body>
</html>
`

  const indexPath = join(outputDir, 'index.html')
  await writeFile(indexPath, html)
  return indexPath
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function extensionForSuffix(suffix: string): string {
  const parts = suffix.split('.')
  return parts[parts.length - 1] ?? 'bin'
}

function formatQuality(quality: IngestFullReferenceScore | undefined): string {
  if (!quality) {
    return ''
  }
  const psnr = Number.isFinite(quality.psnr) ? `${quality.psnr.toFixed(1)} dB` : '∞ dB'
  const ssimulacra = quality.ssimulacra2 == null ? '' : ` · SSIMULACRA2 ${quality.ssimulacra2.toFixed(1)}`
  return `<span>SSIM ${quality.ssim.toFixed(4)} · PSNR ${psnr}${ssimulacra}</span>`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function escapeAttr(value: string): string {
  return escapeHtml(value)
}
