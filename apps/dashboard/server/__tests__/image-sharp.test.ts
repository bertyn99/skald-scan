import { describe, expect, it } from 'vitest'

import { sniffImageContentType } from '../utils/image-sharp'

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
