import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ImageDecodeLimitError,
  MAX_MEDIA_DECODE_BYTES,
  MAX_MEDIA_DECODE_PIXELS,
  isImageCodecFallbackError,
  isWasmRuntimeError,
  isJsquashCodecError,
  readRasterDimensions,
  sniffImageContentType,
  assertDecodableRasterBytes,
  sharp
} from '../utils/image-sharp'

const {
  encodeWebp,
  decodeJpeg,
  resetJsquashInit,
  ensureJsquashInit
} = vi.hoisted(() => ({
  encodeWebp: vi.fn(),
  decodeJpeg: vi.fn(),
  resetJsquashInit: vi.fn(),
  ensureJsquashInit: vi.fn(async () => undefined)
}))

vi.mock('@jsquash/jpeg', () => ({ decode: decodeJpeg }))
vi.mock('@jsquash/png', () => ({ decode: vi.fn() }))
vi.mock('@jsquash/resize', () => ({ default: vi.fn() }))
vi.mock('@jsquash/webp', () => ({ decode: vi.fn(), encode: encodeWebp }))
vi.mock('../utils/jsquash-init', () => ({
  ensureJsquashInit,
  resetJsquashInit
}))


describe('sniffImageContentType', () => {
  it('detects PNG magic bytes', () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer
    expect(sniffImageContentType(bytes)).toBe('image/png')
  })

  it('detects JPEG magic bytes', () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer
    expect(sniffImageContentType(bytes)).toBe('image/jpeg')
  })
})

function pngIhdr(width: number, height: number): ArrayBuffer {
  const ihdr = new Uint8Array(24)
  ihdr.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ihdr[16] = (width >>> 24) & 0xff
  ihdr[17] = (width >>> 16) & 0xff
  ihdr[18] = (width >>> 8) & 0xff
  ihdr[19] = width & 0xff
  ihdr[20] = (height >>> 24) & 0xff
  ihdr[21] = (height >>> 16) & 0xff
  ihdr[22] = (height >>> 8) & 0xff
  ihdr[23] = height & 0xff
  return ihdr.buffer
}

describe('decode limits', () => {
  it('reads PNG IHDR dimensions', () => {
    const dims = readRasterDimensions(pngIhdr(1024, 768), 'image/png')
    expect(dims).toEqual({ width: 1024, height: 768 })
  })

  it('rejects oversized byte buffers', () => {
    const huge = new ArrayBuffer(MAX_MEDIA_DECODE_BYTES + 1)
    expect(() => assertDecodableRasterBytes(huge, 'image/png')).toThrow(ImageDecodeLimitError)
  })

  it('allows tall webtoon strips within pixel budget', () => {
    const ihdr = pngIhdr(720, 10679)
    expect(() => assertDecodableRasterBytes(ihdr, 'image/png')).not.toThrow()
    expect(readRasterDimensions(ihdr, 'image/png')).toEqual({ width: 720, height: 10679 })
  })

  it('rejects excessive dimensions before decode', () => {
    expect(() => assertDecodableRasterBytes(pngIhdr(0x5000, 0x5000), 'image/png'))
      .toThrow(ImageDecodeLimitError)
  })

  it('allows rasters at the 28MP budget', () => {
    const ihdr = pngIhdr(4000, 7000)
    expect(readRasterDimensions(ihdr, 'image/png')).toEqual({ width: 4000, height: 7000 })
    expect(() => assertDecodableRasterBytes(ihdr, 'image/png')).not.toThrow()
  })

  it(`rejects rasters above the ${MAX_MEDIA_DECODE_PIXELS} pixel Worker budget`, () => {
    const ihdr = pngIhdr(4000, 7001)
    expect(readRasterDimensions(ihdr, 'image/png')).toEqual({ width: 4000, height: 7001 })
    expect(() => assertDecodableRasterBytes(ihdr, 'image/png')).toThrow(ImageDecodeLimitError)
  })
})

describe('image codec fallback', () => {
  it('treats WASM unreachable traps as recoverable', () => {
    const trap = Object.assign(new Error('unreachable'), { name: 'RuntimeError' })
    expect(isWasmRuntimeError(trap)).toBe(true)
    expect(isImageCodecFallbackError(trap)).toBe(true)
    expect(isImageCodecFallbackError(new Error('Image codec failed', { cause: trap }))).toBe(true)
    expect(isImageCodecFallbackError(new Error('fetch failed'))).toBe(false)
  })

  it('treats jSquash Encoding error as recoverable', () => {
    const error = new Error('Encoding error.')
    expect(isJsquashCodecError(error)).toBe(true)
    expect(isImageCodecFallbackError(error)).toBe(true)
    expect(isImageCodecFallbackError(
      new Error('Image codec failed (800×12000 image/jpeg, 400000 bytes): Error: Encoding error.', {
        cause: error
      })
    )).toBe(true)
  })
})

describe('ingest encode retry', () => {
  const raster = {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray(16)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    decodeJpeg.mockResolvedValue(raster)
    ensureJsquashInit.mockResolvedValue(undefined)
  })

  it('resets WASM and retries method 4 after a method 6 encoding error', async () => {
    encodeWebp
      .mockRejectedValueOnce(new Error('Encoding error.'))
      .mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer)

    const encoded = await sharp(new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer, {
      contentType: 'image/jpeg'
    })
      .webp({ quality: 82, method: 6 })
      .toBuffer()

    expect(resetJsquashInit).toHaveBeenCalled()
    expect(encodeWebp).toHaveBeenNthCalledWith(1, raster, { quality: 82, method: 6 })
    expect(encodeWebp).toHaveBeenNthCalledWith(2, raster, { quality: 82, method: 4 })
    expect(new Uint8Array(encoded)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('resets WASM after an unreachable trap', async () => {
    encodeWebp.mockRejectedValueOnce(
      Object.assign(new Error('unreachable'), { name: 'RuntimeError' })
    )

    await expect(
      sharp(new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer, { contentType: 'image/jpeg' })
        .webp({ quality: 82, method: 4 })
        .toBuffer()
    ).rejects.toMatchObject({ message: expect.stringContaining('unreachable') })

    expect(resetJsquashInit).toHaveBeenCalled()
  })

  it('resets WASM after a successful encode so the next page starts clean', async () => {
    encodeWebp.mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer)

    await sharp(new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer, { contentType: 'image/jpeg' })
      .webp({ quality: 82, method: 6 })
      .toBuffer()

    expect(resetJsquashInit).toHaveBeenCalled()
  })
})
