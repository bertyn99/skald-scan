import { decode as decodeJpeg } from '@jsquash/jpeg'
import { decode as decodePng } from '@jsquash/png'
import resize from '@jsquash/resize'
import { decode as decodeWebp, encode as encodeWebp } from '@jsquash/webp'

import { DEFAULT_QUALITY } from './image-optimization'

export type SharpFit = 'inside' | 'cover' | 'fill'

export type SharpResizeOptions = {
  fit?: SharpFit
  withoutEnlargement?: boolean
}

export type SharpWebpOptions = {
  quality?: number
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
    height: Math.max(1, Math.round(srcHeight * effective)),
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
    const contentType = resolveContentType(this.input, this.inputOptions?.contentType)
    let image = await decodeRasterImage(this.input, contentType)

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
        linearRGB: true,
      })
    }

    if (this.webpOptions) {
      const quality = this.webpOptions.quality ?? DEFAULT_QUALITY
      return encodeWebp(image, { quality })
    }

    return this.input.slice(0)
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
  quality = DEFAULT_QUALITY
): Promise<ArrayBuffer> {
  return sharp(bytes, { contentType })
    .resize(width, undefined, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toBuffer()
}
