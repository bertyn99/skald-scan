import { describe, expect, it, vi, beforeEach } from 'vitest'

import {
  applyIngestStorageProfile,
  BUILTIN_INGEST_STORAGE_PROFILES,
  resolveIngestStorageProfiles
} from '../utils/ingest-storage-profile'

const mockTransformImageWidth = vi.hoisted(() =>
  vi.fn(async (_bytes: ArrayBuffer, width: number) => {
    const payload = new TextEncoder().encode(`w${width}`)
    return payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
  })
)

const mockSharp = vi.hoisted(() => {
  const pipeline = {
    webp: vi.fn(() => pipeline),
    toBuffer: vi.fn(async () => new TextEncoder().encode('webp-full').buffer)
  }
  return vi.fn(() => pipeline)
})

vi.mock('../utils/image-sharp', () => ({
  sharp: mockSharp,
  transformImageWidth: mockTransformImageWidth,
  ImageDecodeLimitError: class ImageDecodeLimitError extends Error {},
  isImageCodecFallbackError: (error: unknown) =>
    error instanceof Error && error.name === 'ImageDecodeLimitError'
}))

describe('resolveIngestStorageProfiles', () => {
  it('returns all built-in profiles by default', () => {
    expect(resolveIngestStorageProfiles()).toHaveLength(
      Object.keys(BUILTIN_INGEST_STORAGE_PROFILES).length
    )
  })

  it('rejects unknown profile ids', () => {
    expect(() => resolveIngestStorageProfiles(['nope'])).toThrow(/Unknown ingest storage profile/)
  })
})

describe('applyIngestStorageProfile', () => {
  const source = new Uint8Array([1, 2, 3, 4]).buffer

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('matches current production storage shape', async () => {
    const result = await applyIngestStorageProfile(
      source,
      'image/jpeg',
      BUILTIN_INGEST_STORAGE_PROFILES.current
    )

    expect(result.artifacts.map(artifact => artifact.suffix)).toEqual([
      'original.jpg',
      '400w.webp',
      '800w.webp'
    ])
    expect(mockTransformImageWidth).toHaveBeenCalledWith(source, 400, 'image/jpeg', 80)
    expect(mockTransformImageWidth).toHaveBeenCalledWith(source, 800, 'image/jpeg', 80)
    expect(result.totalBytes).toBe(source.byteLength + 4 + 4)
  })

  it('stores only the upstream file for original-only', async () => {
    const result = await applyIngestStorageProfile(
      source,
      'image/png',
      BUILTIN_INGEST_STORAGE_PROFILES['original-only']
    )

    expect(result.artifacts).toEqual([{
      suffix: 'original.png',
      contentType: 'image/png',
      bytes: source
    }])
    expect(mockTransformImageWidth).not.toHaveBeenCalled()
  })

  it('re-encodes a single full-res webp for webp-full', async () => {
    const result = await applyIngestStorageProfile(
      source,
      'image/jpeg',
      BUILTIN_INGEST_STORAGE_PROFILES['webp-full']
    )

    expect(result.artifacts).toEqual([{
      suffix: 'full.webp',
      contentType: 'image/webp',
      bytes: expect.any(ArrayBuffer)
    }])
    expect(mockSharp).toHaveBeenCalledWith(source, { contentType: 'image/jpeg' })
  })

  it('passes quality 90 and method 6 for webp-q90-method6', async () => {
    await applyIngestStorageProfile(
      source,
      'image/jpeg',
      BUILTIN_INGEST_STORAGE_PROFILES['webp-q90-method6']
    )

    expect(mockSharp().webp).toHaveBeenCalledWith({ quality: 90, method: 6 })
  })
})
