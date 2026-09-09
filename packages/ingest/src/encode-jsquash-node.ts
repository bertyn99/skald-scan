import { decode as decodeJpeg } from '@jsquash/jpeg'
import { decode as decodePng } from '@jsquash/png'
import { decode as decodeWebp, encode as encodeWebp } from '@jsquash/webp'

import { ensureNodeJsquashInit, resetNodeJsquashInit } from './jsquash-init-node.ts'
import {
  INGEST_WEBP_METHOD,
  INGEST_WEBP_QUALITY,
  type EncodedIngestPage
} from './utils/store-ingested-page.ts'

export { ensureNodeJsquashInit } from './jsquash-init-node.ts'

function normalizeContentType(value: string | undefined): string | null {
  if (!value) {
    return null
  }
  const base = value.split(';')[0]?.trim().toLowerCase() ?? ''
  if (base === 'image/jpg') {
    return 'image/jpeg'
  }
  return base || null
}

function sniffImageContentType(bytes: ArrayBuffer): string | null {
  const view = new Uint8Array(bytes)
  if (view.length >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    view.length >= 8
    && view[0] === 0x89
    && view[1] === 0x50
    && view[2] === 0x4e
    && view[3] === 0x47
  ) {
    return 'image/png'
  }
  if (
    view.length >= 12
    && view[0] === 0x52
    && view[1] === 0x49
    && view[2] === 0x46
    && view[3] === 0x46
    && view[8] === 0x57
    && view[9] === 0x45
    && view[10] === 0x42
    && view[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

function isRecoverableCodecError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  const lower = error.message.toLowerCase()
  return (
    lower.includes('unreachable')
    || lower.includes('encoding error')
    || lower.includes('decoding error')
    || lower.includes('unwrap_throw')
  )
}

type RasterType = 'image/jpeg' | 'image/png' | 'image/webp'
type RasterImage = Awaited<ReturnType<typeof decodeJpeg>>

async function decodeRaster(bytes: ArrayBuffer, contentType: RasterType): Promise<RasterImage> {
  switch (contentType) {
    case 'image/jpeg':
      return decodeJpeg(bytes)
    case 'image/png':
      return decodePng(bytes)
    case 'image/webp':
      return decodeWebp(bytes)
    default: {
      const _exhaustive: never = contentType
      throw new Error(`Unsupported image format for ingest encode: ${String(_exhaustive)}`)
    }
  }
}

async function encodeWebpWithMethod(
  image: RasterImage,
  method: number
): Promise<ArrayBuffer> {
  return encodeWebp(image, {
    quality: INGEST_WEBP_QUALITY,
    method
  })
}

/**
 * Compile JPEG/PNG/WebP WASM from disk. Do not decode a dummy PNG — tiny
 * fixtures and pooled `Buffer.buffer` views trap squoosh_png (`unwrap_throw`).
 */
export function warmNodeJsquash(): Promise<void> {
  return ensureNodeJsquashInit()
}

/**
 * Node / Coolify jSquash encode. Same q80 / method 6 as the Worker encoder.
 * WASM is compiled from disk (`jsquash-init-node.ts`), not `?module`.
 */
export async function encodeJsquashNode(
  originalBytes: ArrayBuffer,
  contentType: string
): Promise<EncodedIngestPage> {
  const resolved = normalizeContentType(contentType) ?? sniffImageContentType(originalBytes)
  if (resolved !== 'image/jpeg' && resolved !== 'image/png' && resolved !== 'image/webp') {
    return { bytes: originalBytes, contentType }
  }

  try {
    await ensureNodeJsquashInit()
    const image = await decodeRaster(originalBytes, resolved)
    try {
      const encoded = await encodeWebpWithMethod(image, INGEST_WEBP_METHOD)
      return { bytes: encoded, contentType: 'image/webp' }
    } catch (error) {
      if (!isRecoverableCodecError(error) || INGEST_WEBP_METHOD <= 4) {
        throw error
      }
      resetNodeJsquashInit()
      await ensureNodeJsquashInit()
      const encoded = await encodeWebpWithMethod(image, 4)
      return { bytes: encoded, contentType: 'image/webp' }
    }
  } catch (error) {
    if (!isRecoverableCodecError(error)) {
      throw error
    }
    resetNodeJsquashInit()
    return { bytes: originalBytes, contentType }
  }
}
