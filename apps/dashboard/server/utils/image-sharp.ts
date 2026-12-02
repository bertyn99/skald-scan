import { decode as decodeJpeg } from '@jsquash/jpeg'
import { decode as decodePng } from '@jsquash/png'
import resize from '@jsquash/resize'
import { decode as decodeWebp, encode as encodeWebp } from '@jsquash/webp'

import { DEFAULT_QUALITY } from './image-optimization'
import { ensureJsquashInit, resetJsquashInit } from './jsquash-init'

/** Reject oversized downloads before WASM decode (Workers memory). */
export const MAX_MEDIA_DECODE_BYTES = 20 * 1024 * 1024

/**
 * Max width × height after decode.
 * Workers isolates are ~128MB; RGBA at 28MP is ~112MB. Encode may still
 * trap (`Encoding error.` / `unreachable`) or trip `exceededMemory` — those
 * paths store the original instead of failing the Job.
 */
export const MAX_MEDIA_DECODE_PIXELS = 28_000_000

/** Max width after decode (panorama guard). */
export const MAX_MEDIA_DECODE_WIDTH = 8_000

/** Max height after decode (webtoon scroll strips can exceed width limits). */
export const MAX_MEDIA_DECODE_HEIGHT = 16_384

/** @deprecated Use {@link MAX_MEDIA_DECODE_WIDTH} / {@link MAX_MEDIA_DECODE_HEIGHT}. */
export const MAX_MEDIA_DECODE_DIMENSION = MAX_MEDIA_DECODE_WIDTH

export class ImageDecodeLimitError extends Error {
  readonly statusCode = 413

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'ImageDecodeLimitError'
  }
}

export function isWasmRuntimeError(error: unknown): boolean {
  if (typeof WebAssembly !== 'undefined' && error instanceof WebAssembly.RuntimeError) {
    return true
  }
  if (!(error instanceof Error)) {
    return false
  }
  if (error.name === 'RuntimeError') {
    return true
  }
  return error.message.toLowerCase().includes('unreachable')
}

/** jSquash throws a plain Error when libwebp/mozjpeg returns null. */
export function isJsquashCodecError(error: unknown): boolean {
  return error instanceof Error && codecMessageLooksRecoverable(error.message)
}

function codecMessageLooksRecoverable(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('unreachable')
    || lower.includes('encoding error')
    || lower.includes('decoding error')
  )
}

/** Decode/encode failures that should store or serve the original instead of failing the job. */
export function isImageCodecFallbackError(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (
      current instanceof ImageDecodeLimitError
      || isWasmRuntimeError(current)
      || isJsquashCodecError(current)
    ) {
      return true
    }
    current = current instanceof Error ? current.cause : undefined
  }
  return false
}

function wrapImageCodecError(
  error: unknown,
  context: { contentType: string, byteLength: number, width?: number, height?: number }
): Error {
  if (error instanceof ImageDecodeLimitError) {
    return error
  }
  const size = context.width && context.height
    ? `${context.width}×${context.height} ${context.contentType}, ${context.byteLength} bytes`
    : `${context.contentType}, ${context.byteLength} bytes`
  const detail = error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error)
  const wrapped = new Error(`Image codec failed (${size}): ${detail}`, {
    cause: error
  })
  wrapped.name = error instanceof Error ? error.name : 'ImageCodecError'
  return wrapped
}

export type SharpFit = 'inside' | 'cover' | 'fill'

export type SharpResizeOptions = {
  fit?: SharpFit
  withoutEnlargement?: boolean
}

export type SharpWebpOptions = {
  quality?: number
  /** libwebp effort 0–6. Default 4. Higher = slower, usually smaller at the same quality. */
  method?: number
}

export type SharpInputOptions = {
  contentType?: string
}

const normalizeContentType = (value: string | undefined): string | null => {
  if (!value) return null
  const base = value.split(';')[0]?.trim().toLowerCase() ?? ''
  if (base === 'image/jpg') return 'image/jpeg'
  return base || null
}

export const sniffImageContentType = (bytes: ArrayBuffer): string | null => {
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

type RasterDimensions = { width: number, height: number }

const assertRasterDimensions = (width: number, height: number): void => {
  if (
    width <= 0
    || height <= 0
    || width > MAX_MEDIA_DECODE_WIDTH
    || height > MAX_MEDIA_DECODE_HEIGHT
    || width * height > MAX_MEDIA_DECODE_PIXELS
  ) {
    throw new ImageDecodeLimitError(
      `Image dimensions ${width}×${height} exceed decode limits`
    )
  }
}

const readPngDimensions = (view: Uint8Array): RasterDimensions | null => {
  if (view.length < 24) return null
  if (view[0] !== 0x89 || view[1] !== 0x50 || view[2] !== 0x4e || view[3] !== 0x47) {
    return null
  }
  const width = (view[16]! << 24) | (view[17]! << 16) | (view[18]! << 8) | view[19]!
  const height = (view[20]! << 24) | (view[21]! << 16) | (view[22]! << 8) | view[23]!
  return { width, height }
}

const readJpegDimensions = (view: Uint8Array): RasterDimensions | null => {
  if (view.length < 4 || view[0] !== 0xff || view[1] !== 0xd8) {
    return null
  }
  let offset = 2
  while (offset + 9 < view.length) {
    if (view[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = view[offset + 1]!
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2
      continue
    }
    const segmentLength = (view[offset + 2]! << 8) | view[offset + 3]!
    if (segmentLength < 2) {
      return null
    }
    const isSof = marker === 0xc0 || marker === 0xc1 || marker === 0xc2
      || marker === 0xc3 || marker === 0xc5 || marker === 0xc6
      || marker === 0xc7 || marker === 0xc9 || marker === 0xca || marker === 0xcb
    if (isSof && offset + 7 < view.length) {
      const height = (view[offset + 5]! << 8) | view[offset + 6]!
      const width = (view[offset + 7]! << 8) | view[offset + 8]!
      return { width, height }
    }
    offset += 2 + segmentLength
  }
  return null
}

const readWebpDimensions = (view: Uint8Array): RasterDimensions | null => {
  if (view.length < 30) return null
  if (view[0] !== 0x52 || view[1] !== 0x49 || view[2] !== 0x46 || view[3] !== 0x46) {
    return null
  }
  if (view[8] !== 0x57 || view[9] !== 0x45 || view[10] !== 0x42 || view[11] !== 0x50) {
    return null
  }
  const chunk = String.fromCharCode(view[12]!, view[13]!, view[14]!, view[15]!)
  if (chunk === 'VP8 ') {
    const width = view[26]! | (view[27]! << 8)
    const height = view[28]! | (view[29]! << 8)
    return { width: width & 0x3fff, height: height & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = view[21]! | (view[22]! << 8) | (view[23]! << 16) | (view[24]! << 24)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >> 14) & 0x3fff) + 1
    return { width, height }
  }
  if (chunk === 'VP8X' && view.length >= 30) {
    const width = 1 + (view[24]! | (view[25]! << 8) | (view[26]! << 16))
    const height = 1 + (view[27]! | (view[28]! << 8) | (view[29]! << 16))
    return { width, height }
  }
  return null
}

export const readRasterDimensions = (
  bytes: ArrayBuffer,
  contentType: string
): RasterDimensions | null => {
  const view = new Uint8Array(bytes)
  switch (contentType) {
    case 'image/png':
      return readPngDimensions(view)
    case 'image/jpeg':
      return readJpegDimensions(view)
    case 'image/webp':
      return readWebpDimensions(view)
    default:
      return null
  }
}

export const assertDecodableRasterBytes = (bytes: ArrayBuffer, contentType: string): void => {
  if (bytes.byteLength > MAX_MEDIA_DECODE_BYTES) {
    throw new ImageDecodeLimitError(
      `Image exceeds maximum size of ${MAX_MEDIA_DECODE_BYTES} bytes`
    )
  }
  const dims = readRasterDimensions(bytes, contentType)
  if (dims) {
    assertRasterDimensions(dims.width, dims.height)
  }
}

async function decodeRasterImage(bytes: ArrayBuffer, contentType: string): Promise<ImageData> {
  switch (contentType) {
    case 'image/jpeg':
      return decodeJpeg(bytes)
    case 'image/png':
      return decodePng(bytes)
    case 'image/webp':
      return decodeWebp(bytes)
    default:
      throw new Error(`Unsupported image format for processing: ${contentType}`)
  }
}

function resolveContentType(bytes: ArrayBuffer, hint?: string): string {
  const fromHint = normalizeContentType(hint)
  if (fromHint) return fromHint
  const sniffed = sniffImageContentType(bytes)
  if (sniffed) return sniffed
  throw new Error('Could not determine image format (pass contentType)')
}

function computeTargetSize(
  srcWidth: number,
  srcHeight: number,
  targetWidth?: number,
  targetHeight?: number,
  fit: SharpFit = 'inside',
  withoutEnlargement = true
): { width: number, height: number } {
  if (!targetWidth && !targetHeight) {
    return { width: srcWidth, height: srcHeight }
  }

  if (fit !== 'inside') {
    throw new Error(`Resize fit "${fit}" is not implemented`)
  }

  if (targetWidth && !targetHeight) {
    if (withoutEnlargement && srcWidth <= targetWidth) {
      return { width: srcWidth, height: srcHeight }
    }
    const height = Math.max(1, Math.round(srcHeight * (targetWidth / srcWidth)))
    return { width: targetWidth, height }
  }

  if (!targetWidth && targetHeight) {
    if (withoutEnlargement && srcHeight <= targetHeight) {
      return { width: srcWidth, height: srcHeight }
    }
    const width = Math.max(1, Math.round(srcWidth * (targetHeight / srcHeight)))
    return { width, height: targetHeight }
  }

  const scale = Math.min(targetWidth! / srcWidth, targetHeight! / srcHeight)
  const effective = withoutEnlargement ? Math.min(scale, 1) : scale
  return {
    width: Math.max(1, Math.round(srcWidth * effective)),
    height: Math.max(1, Math.round(srcHeight * effective))
  }
}

class SharpPipeline {
  private resizeWidth?: number
  private resizeHeight?: number
  private resizeOptions: SharpResizeOptions = {}
  private webpOptions: SharpWebpOptions | null = null

  constructor(
    private readonly input: ArrayBuffer,
    private readonly inputOptions?: SharpInputOptions
  ) {}

  resize(
    width?: number,
    height?: number,
    options?: SharpResizeOptions
  ): this {
    this.resizeWidth = width
    this.resizeHeight = height
    if (options) {
      this.resizeOptions = { ...this.resizeOptions, ...options }
    }
    return this
  }

  webp(options?: SharpWebpOptions): this {
    this.webpOptions = options ?? {}
    return this
  }

  async toBuffer(): Promise<ArrayBuffer> {
    await ensureJsquashInit()
    const contentType = resolveContentType(this.input, this.inputOptions?.contentType)
    assertDecodableRasterBytes(this.input, contentType)
    const headerDims = readRasterDimensions(this.input, contentType)

    try {
      let image = await decodeRasterImage(this.input, contentType)
      assertRasterDimensions(image.width, image.height)

      const target = computeTargetSize(
        image.width,
        image.height,
        this.resizeWidth,
        this.resizeHeight,
        this.resizeOptions.fit ?? 'inside',
        this.resizeOptions.withoutEnlargement ?? true
      )

      if (target.width !== image.width || target.height !== image.height) {
        image = await resize(image, {
          width: target.width,
          height: target.height,
          method: 'lanczos3',
          fitMethod: 'stretch',
          premultiply: true,
          linearRGB: true
        })
      }

      if (this.webpOptions) {
        const quality = this.webpOptions.quality ?? DEFAULT_QUALITY
        const method = this.webpOptions.method
        try {
          return await encodeWebp(image, method == null ? { quality } : { quality, method })
        } catch (error) {
          if (!isJsquashCodecError(error) || method == null || method <= 4) {
            throw error
          }
          resetJsquashInit()
          await ensureJsquashInit()
          return await encodeWebp(image, { quality, method: 4 })
        }
      }

      return this.input.slice(0)
    } catch (error) {
      if (isWasmRuntimeError(error) || isJsquashCodecError(error)) {
        resetJsquashInit()
      }
      throw wrapImageCodecError(error, {
        contentType,
        byteLength: this.input.byteLength,
        width: headerDims?.width,
        height: headerDims?.height
      })
    } finally {
      // Drop grown WASM heaps between pages. Emscripten linear memory does not
      // shrink; the next encode re-inits a fresh module.
      resetJsquashInit()
    }
  }
}

/** Sharp-style entrypoint; encoding uses jSquash (WASM) under the hood. */
export function sharp(input: ArrayBuffer, options?: SharpInputOptions): SharpPipeline {
  return new SharpPipeline(input, options)
}

export async function transformImageWidth(
  bytes: ArrayBuffer,
  width: number,
  contentType: string,
  quality: number = DEFAULT_QUALITY
): Promise<ArrayBuffer> {
  return sharp(bytes, { contentType })
    .resize(width, undefined, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toBuffer()
}
