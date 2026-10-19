import { describe, expect, it } from 'vitest'

import { computePsnr, computeSsim, scoreRgbaPair } from '../quality-eval/metrics.ts'

function rgba(pixels: number[][]): { data: Uint8ClampedArray, width: number, height: number } {
  const height = pixels.length
  const width = pixels[0]!.length / 4
  const data = new Uint8ClampedArray(pixels.flat())
  return { data, width, height }
}

function fill(width: number, height: number, rgbaValue: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgbaValue[0]
    data[i + 1] = rgbaValue[1]
    data[i + 2] = rgbaValue[2]
    data[i + 3] = rgbaValue[3]
  }
  return { data, width, height }
}

describe('computePsnr', () => {
  it('is infinite when RGB pixels match', () => {
    const image = fill(2, 2, [12, 34, 56, 255])
    expect(computePsnr(image, image)).toBe(Number.POSITIVE_INFINITY)
  })

  it('ignores alpha when computing mean squared error', () => {
    const reference = rgba([[10, 20, 30, 255]])
    const candidate = rgba([[10, 20, 30, 1]])
    expect(computePsnr(reference, candidate)).toBe(Number.POSITIVE_INFINITY)
  })

  it('matches the RGB PSNR identity for a one-channel error of 1', () => {
    const reference = rgba([[0, 0, 0, 255]])
    const candidate = rgba([[1, 0, 0, 255]])
    const mse = 1 / 3
    const expected = 10 * Math.log10((255 * 255) / mse)
    expect(computePsnr(reference, candidate)).toBeCloseTo(expected, 10)
  })

  it('rejects rasters of different size', () => {
    expect(() => computePsnr(fill(1, 1, [0, 0, 0, 255]), fill(2, 1, [0, 0, 0, 255])))
      .toThrow(/same dimensions/)
  })
})

describe('computeSsim', () => {
  it('is 1 for identical luma', () => {
    const image = fill(8, 8, [40, 80, 120, 255])
    expect(computeSsim(image, image)).toBe(1)
  })

  it('drops below 1 when RGB shifts', () => {
    const reference = fill(8, 8, [40, 80, 120, 255])
    const candidate = fill(8, 8, [48, 88, 128, 255])
    const ssim = computeSsim(reference, candidate)
    expect(ssim).toBeGreaterThan(0.9)
    expect(ssim).toBeLessThan(1)
  })
})

describe('scoreRgbaPair', () => {
  it('returns psnr, ssim, and a null SSIMULACRA2 placeholder', () => {
    const image = fill(8, 8, [16, 16, 16, 255])
    expect(scoreRgbaPair(image, image)).toEqual({
      psnr: Number.POSITIVE_INFINITY,
      ssim: 1,
      ssimulacra2: null
    })
  })
})
