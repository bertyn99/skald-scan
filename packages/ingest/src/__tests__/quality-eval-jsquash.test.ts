import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { decodeJsquashNode, encodeJsquashNode, warmNodeJsquash } from '../encode-jsquash-node.ts'
import { computeSsim } from '../quality-eval/metrics.ts'
import { runQualityEval } from '../quality-eval/run.ts'
import { encodePngRgba } from '../quality-eval/ssimulacra2.ts'

function gradient(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      data[i] = Math.round((x / (width - 1)) * 255)
      data[i + 1] = Math.round((y / (height - 1)) * 255)
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  return { data, width, height }
}

describe('jSquash quality ranking', () => {
  it('scores a high-quality WebP closer to the source than a low-quality encode', async () => {
    await warmNodeJsquash()
    const raster = gradient(32, 32)
    const png = encodePngRgba(raster)
    const source = Uint8Array.from(png).buffer as ArrayBuffer
    const [low, high] = await Promise.all([
      encodeJsquashNode(source, 'image/png', { quality: 10, method: 6 }),
      encodeJsquashNode(source, 'image/png', { quality: 90, method: 6 })
    ])

    const reference = await decodeJsquashNode(source, 'image/png')
    const lowDecoded = await decodeJsquashNode(low.bytes, 'image/webp')
    const highDecoded = await decodeJsquashNode(high.bytes, 'image/webp')

    expect(computeSsim(reference, highDecoded)).toBeGreaterThan(computeSsim(reference, lowDecoded))
    expect(high.bytes.byteLength).toBeGreaterThan(low.bytes.byteLength)
  })

  it('writes a rate-distortion report for a local corpus', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'skald-quality-eval-'))
    try {
      const png = encodePngRgba(gradient(32, 32))
      await writeFile(join(dir, 'page.png'), png)
      const outputDir = join(dir, 'out')
      const result = await runQualityEval({
        inputDir: dir,
        chapters: [],
        pages: 4,
        outputDir,
        qualities: [40, 90],
        method: 6,
        skipSsimulacra2: true,
        help: false
      })

      const q40 = result.summary.find(item => item.quality === 40)
      const q90 = result.summary.find(item => item.quality === 90)
      expect(q90?.avgSsim).toBeGreaterThan(q40?.avgSsim ?? 0)
      expect(result.ssimulacra2).toBe('skipped')
      const html = await readFile(join(outputDir, 'index.html'), 'utf8')
      expect(html).toContain('webp-q90-method6')
      expect(html).toContain('SSIM')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
