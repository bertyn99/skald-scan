import { describe, expect, it } from 'vitest'

import {
  ImageDecodeLimitError,
  MAX_MEDIA_DECODE_BYTES,
  readRasterDimensions,
  sniffImageContentType,
  assertDecodableRasterBytes,
} from '../utils/image-sharp'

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

describe('decode limits', () => {
  it('reads PNG IHDR dimensions', () => {
    const ihdr = new Uint8Array(24)
    ihdr.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ihdr[16] = 0
    ihdr[17] = 0
    ihdr[18] = 0x04
    ihdr[19] = 0x00
    ihdr[20] = 0
    ihdr[21] = 0
    ihdr[22] = 0x03
    ihdr[23] = 0x00
    const dims = readRasterDimensions(ihdr.buffer, 'image/png')
    expect(dims).toEqual({ width: 1024, height: 768 })
  })

  it('rejects oversized byte buffers', () => {
    const huge = new ArrayBuffer(MAX_MEDIA_DECODE_BYTES + 1)
    expect(() => assertDecodableRasterBytes(huge, 'image/png')).toThrow(ImageDecodeLimitError)
  })

  it('allows tall webtoon strips within pixel budget', () => {
    const ihdr = new Uint8Array(24)
    ihdr.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ihdr[16] = 0x00
    ihdr[17] = 0x00
    ihdr[18] = 0x02
    ihdr[19] = 0xd0
    ihdr[20] = 0x00
    ihdr[21] = 0x00
    ihdr[22] = 0x29
    ihdr[23] = 0xb7
    expect(() => assertDecodableRasterBytes(ihdr.buffer, 'image/png')).not.toThrow()
    expect(readRasterDimensions(ihdr.buffer, 'image/png')).toEqual({ width: 720, height: 10679 })
  })

  it('rejects excessive dimensions before decode', () => {
    const ihdr = new Uint8Array(24)
    ihdr.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ihdr[16] = 0x00
    ihdr[17] = 0x00
    ihdr[18] = 0x50
    ihdr[19] = 0x00
    ihdr[20] = 0x00
    ihdr[21] = 0x00
    ihdr[22] = 0x50
    ihdr[23] = 0x00
    expect(() => assertDecodableRasterBytes(ihdr.buffer, 'image/png')).toThrow(ImageDecodeLimitError)
  })
})
