import { mkdir, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { INGEST_WEBP_METHOD, INGEST_WEBP_QUALITY } from '@skald-scan/shared'

import { finitePsnr } from './metrics.ts'

type GalleryVariant = {
  profileId: string
  bytes: number
  psnr: number
  ssim: number
  ssimulacra2: number | null
}

type GalleryImage = {
  image: string
  sourceBytes: number
  variants: GalleryVariant[]
}

type GallerySummary = {
  profileId: string
  avgBytes: number
  avgSsim: number
  avgPsnr: number
  avgSsimulacra2: number | null
  bytesRatioVsBaseline: number | null
  ssimDeltaVsBaseline: number | null
}

export async function writeQualityEvalGallery(input: {
  outputDir: string
  images: GalleryImage[]
  summary: GallerySummary[]
}): Promise<string> {
  await mkdir(input.outputDir, { recursive: true })
  const pageBlocks = input.images.map((image) => {
    const stem = image.image.replace(/\.[^.]+$/, '')
    const sourceExt = extname(image.image).slice(1) || 'bin'
    const cards = [
      renderCard(`${stem}-original.${sourceExt}`, 'Original', image.sourceBytes, null),
      ...image.variants.map(variant => renderCard(
        `${stem}-${variant.profileId}.webp`,
        variant.profileId,
        variant.bytes,
        variant
      ))
    ]
    return `
      <section>
        <h2>${escapeHtml(image.image)} · source ${formatBytes(image.sourceBytes)}</h2>
        <div class="grid">${cards.join('')}</div>
      </section>`
  })

  const summaryRows = input.summary.map((item) => {
    const vsBytes = item.bytesRatioVsBaseline == null ? '—' : item.bytesRatioVsBaseline.toFixed(3)
    const vsSsim = item.ssimDeltaVsBaseline == null
      ? '—'
      : `${item.ssimDeltaVsBaseline >= 0 ? '+' : ''}${item.ssimDeltaVsBaseline.toFixed(4)}`
    const ssimulacra = item.avgSsimulacra2 == null ? '—' : item.avgSsimulacra2.toFixed(2)
    return `<tr>
      <td>${escapeHtml(item.profileId)}</td>
      <td>${formatBytes(item.avgBytes)}</td>
      <td>${vsBytes}</td>
      <td>${item.avgSsim.toFixed(4)}</td>
      <td>${vsSsim}</td>
      <td>${item.avgPsnr.toFixed(2)}</td>
      <td>${ssimulacra}</td>
    </tr>`
  }).join('')

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>jSquash WebP quality eval</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #111; color: #eee; }
    h1, h2 { font-weight: 600; }
    h1 { margin: 1.5rem 1.25rem 0.5rem; font-size: 1.25rem; }
    p.hint { margin: 0 1.25rem 1.5rem; color: #aaa; max-width: 80ch; }
    table { margin: 0 1.25rem 2rem; border-collapse: collapse; font-size: 0.9rem; }
    th, td { border: 1px solid #333; padding: 0.4rem 0.65rem; text-align: right; }
    th:first-child, td:first-child { text-align: left; }
    section { padding: 0 1.25rem 2rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1rem; }
    figure { margin: 0; background: #1c1c1c; border: 1px solid #333; border-radius: 8px; overflow: hidden; }
    img { display: block; width: 100%; height: 420px; object-fit: contain; background: #000; }
    figcaption { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.6rem 0.75rem; font-size: 0.85rem; }
    figcaption span { color: #9ad; }
  </style>
</head>
<body>
  <h1>jSquash WebP quality eval</h1>
  <p class="hint">PSNR and SSIM are full-reference against the decoded source. SSIMULACRA2 is included when the binary is on PATH (or SSIMULACRA2_BIN). Production ingest is q${INGEST_WEBP_QUALITY} method ${INGEST_WEBP_METHOD}.</p>
  <table>
    <thead>
      <tr>
        <th>Profile</th><th>Avg size</th><th>vs prod</th><th>SSIM</th><th>Δ SSIM</th><th>PSNR</th><th>SSIMULACRA2</th>
      </tr>
    </thead>
    <tbody>${summaryRows}</tbody>
  </table>
  ${pageBlocks.join('')}
</body>
</html>
`

  const indexPath = join(input.outputDir, 'index.html')
  await writeFile(indexPath, html)
  return indexPath
}

function renderCard(
  fileName: string,
  label: string,
  bytes: number,
  quality: GalleryVariant | null
): string {
  const scores = quality
    ? `<span>SSIM ${quality.ssim.toFixed(4)} · PSNR ${formatPsnr(quality.psnr)}${formatSsimulacra(quality.ssimulacra2)}</span>`
    : ''
  return `
        <figure>
          <a href="images/${escapeAttr(fileName)}" target="_blank" rel="noreferrer">
            <img src="images/${escapeAttr(fileName)}" alt="${escapeHtml(label)}" />
          </a>
          <figcaption>
            <strong>${escapeHtml(label)}</strong>
            <span>${formatBytes(bytes)}</span>
            ${scores}
          </figcaption>
        </figure>`
}

function formatPsnr(psnr: number): string {
  if (!Number.isFinite(psnr)) {
    return '∞ dB'
  }
  return `${finitePsnr(psnr).toFixed(1)} dB`
}

function formatSsimulacra(value: number | null): string {
  return value == null ? '' : ` · SSIMULACRA2 ${value.toFixed(1)}`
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
