export type RgbaRaster = {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
}

export type FullReferenceScore = {
  psnr: number
  ssim: number
  ssimulacra2: number | null
}

const BLOCK = 8
const L = 255
const C1 = (0.01 * L) ** 2
const C2 = (0.03 * L) ** 2
const LUMA_R = 0.299
const LUMA_G = 0.587
const LUMA_B = 0.114

function assertSameRaster(reference: RgbaRaster, candidate: RgbaRaster): number {
  if (reference.width !== candidate.width || reference.height !== candidate.height) {
    throw new Error('Full-reference scores require rasters of the same dimensions')
  }
  const pixels = reference.width * reference.height
  const expected = pixels * 4
  if (reference.data.length < expected || candidate.data.length < expected) {
    throw new Error('RGBA raster is shorter than width × height × 4')
  }
  return pixels
}

function lumaAt(raster: RgbaRaster, pixelIndex: number): number {
  const offset = pixelIndex * 4
  return LUMA_R * raster.data[offset]!
    + LUMA_G * raster.data[offset + 1]!
    + LUMA_B * raster.data[offset + 2]!
}

export function computePsnr(reference: RgbaRaster, candidate: RgbaRaster): number {
  const pixels = assertSameRaster(reference, candidate)
  let sumSq = 0
  for (let i = 0; i < pixels; i += 1) {
    const offset = i * 4
    const dr = reference.data[offset]! - candidate.data[offset]!
    const dg = reference.data[offset + 1]! - candidate.data[offset + 1]!
    const db = reference.data[offset + 2]! - candidate.data[offset + 2]!
    sumSq += dr * dr + dg * dg + db * db
  }
  const mse = sumSq / (pixels * 3)
  if (mse === 0) {
    return Number.POSITIVE_INFINITY
  }
  return 10 * Math.log10((L * L) / mse)
}

function ssimWindow(
  reference: RgbaRaster,
  candidate: RgbaRaster,
  startX: number,
  startY: number,
  winW: number,
  winH: number
): number {
  const n = winW * winH
  let sumX = 0
  let sumY = 0
  let sumX2 = 0
  let sumY2 = 0
  let sumXY = 0

  for (let y = 0; y < winH; y += 1) {
    for (let x = 0; x < winW; x += 1) {
      const index = (startY + y) * reference.width + (startX + x)
      const xv = lumaAt(reference, index)
      const yv = lumaAt(candidate, index)
      sumX += xv
      sumY += yv
      sumX2 += xv * xv
      sumY2 += yv * yv
      sumXY += xv * yv
    }
  }

  const muX = sumX / n
  const muY = sumY / n
  const sigmaX2 = sumX2 / n - muX * muX
  const sigmaY2 = sumY2 / n - muY * muY
  const sigmaXY = sumXY / n - muX * muY

  return ((2 * muX * muY + C1) * (2 * sigmaXY + C2))
    / ((muX * muX + muY * muY + C1) * (sigmaX2 + sigmaY2 + C2))
}

export function computeSsim(reference: RgbaRaster, candidate: RgbaRaster): number {
  assertSameRaster(reference, candidate)
  const { width, height } = reference
  if (width < BLOCK || height < BLOCK) {
    return ssimWindow(reference, candidate, 0, 0, width, height)
  }

  const cols = Math.floor(width / BLOCK)
  const rows = Math.floor(height / BLOCK)
  let sum = 0
  let count = 0
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      sum += ssimWindow(reference, candidate, col * BLOCK, row * BLOCK, BLOCK, BLOCK)
      count += 1
    }
  }
  return sum / count
}

export function scoreRgbaPair(
  reference: RgbaRaster,
  candidate: RgbaRaster,
  ssimulacra2: number | null = null
): FullReferenceScore {
  return {
    psnr: computePsnr(reference, candidate),
    ssim: computeSsim(reference, candidate),
    ssimulacra2
  }
}

export function finitePsnr(psnr: number): number {
  return Number.isFinite(psnr) ? psnr : 99
}
