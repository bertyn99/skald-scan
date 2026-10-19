import { decodeJsquashNode, encodeJsquashNode } from '../encode-jsquash-node.ts'
import { scoreRgbaPair, type FullReferenceScore, type RgbaRaster } from './metrics.ts'
import { scoreSsimulacra2 } from './ssimulacra2.ts'

export type EncodedVariantScore = FullReferenceScore & {
  profileId: string
  quality: number
  method: number
  bytes: number
}

function asRaster(image: { data: Uint8ClampedArray | Uint8Array, width: number, height: number }): RgbaRaster {
  return {
    data: image.data,
    width: image.width,
    height: image.height
  }
}

export async function scoreDecodedPair(
  reference: RgbaRaster,
  candidate: RgbaRaster,
  skipSsimulacra2: boolean
): Promise<FullReferenceScore> {
  const ssimulacra2 = skipSsimulacra2
    ? null
    : await scoreSsimulacra2(reference, candidate)
  return scoreRgbaPair(reference, candidate, ssimulacra2)
}

export async function scoreEncodedImage(
  referenceBytes: ArrayBuffer,
  referenceContentType: string,
  encodedBytes: ArrayBuffer,
  encodedContentType: string,
  skipSsimulacra2 = false
): Promise<FullReferenceScore> {
  const reference = asRaster(await decodeJsquashNode(referenceBytes, referenceContentType))
  const candidate = asRaster(await decodeJsquashNode(encodedBytes, encodedContentType))
  return scoreDecodedPair(reference, candidate, skipSsimulacra2)
}

export async function encodeAndScoreVariant(
  referenceBytes: ArrayBuffer,
  referenceContentType: string,
  quality: number,
  method: number,
  skipSsimulacra2 = false
): Promise<{ encoded: ArrayBuffer, score: EncodedVariantScore }> {
  const encoded = await encodeJsquashNode(referenceBytes, referenceContentType, { quality, method })
  const score = await scoreEncodedImage(
    referenceBytes,
    referenceContentType,
    encoded.bytes,
    encoded.contentType,
    skipSsimulacra2
  )
  return {
    encoded: encoded.bytes,
    score: {
      profileId: webpProfileId(quality, method),
      quality,
      method,
      bytes: encoded.bytes.byteLength,
      ...score
    }
  }
}

export function webpProfileId(quality: number, method: number): string {
  return `webp-q${quality}-method${method}`
}
