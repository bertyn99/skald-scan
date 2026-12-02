import { DEFAULT_QUALITY, INGEST_WEBP_METHOD, INGEST_WEBP_QUALITY } from '@skald-scan/shared'
import { isImageCodecFallbackError, sharp, transformImageWidth } from './image-sharp'
import type { StorageBucketBinding } from './storage'

/** Tracks the production encode settings; e.g. 'webp-q74-method6'. */
const currentWebpProfileId = `webp-q${INGEST_WEBP_QUALITY}-method${INGEST_WEBP_METHOD}` as const

export type IngestStorageProfileId
  = | 'current'
    | 'original-only'
    | 'original-plus-800'
    | 'webp-full'
    | typeof currentWebpProfileId
    | 'webp-q80-method6'
    | 'webp-q83-method6'
    | 'webp-q85-method6'
    | 'webp-q90-method4'
    | 'webp-q90-method5'
    | 'webp-q90-method6'
    | 'webp-800-only'

export type IngestStorageProfileDef = {
  id: string
  label: string
  description: string
  storeOriginal: boolean
  variantWidths: readonly number[]
  reencodeOriginalAsWebp: boolean
  quality: number
  method?: number
}

export type IngestStorageArtifact = {
  suffix: string
  contentType: string
  bytes: ArrayBuffer
  r2Key?: string
}

export type IngestFullReferenceScore = {
  psnr: number
  ssim: number
  ssimulacra2: number | null
}

export type IngestStorageProfileResult = {
  profileId: string
  label: string
  artifacts: IngestStorageArtifact[]
  totalBytes: number
  quality?: IngestFullReferenceScore
}

function webpFullProfile(
  id: IngestStorageProfileId,
  quality: number,
  method: number
): IngestStorageProfileDef {
  return {
    id,
    label: `WebP full-res q${quality} method ${method}`,
    description: `Full-resolution WebP at quality ${quality} with libwebp method ${method}.`,
    storeOriginal: false,
    variantWidths: [],
    reencodeOriginalAsWebp: true,
    quality: quality as MediaAllowedQuality,
    method
  }
}

export const BUILTIN_INGEST_STORAGE_PROFILES: Record<IngestStorageProfileId, IngestStorageProfileDef> = {
  current: {
    id: 'current',
    label: 'Current production',
    description: 'Store the upstream file plus 400w and 800w WebP variants (q80).',
    storeOriginal: true,
    variantWidths: [400, 800],
    reencodeOriginalAsWebp: false,
    quality: DEFAULT_QUALITY
  },
  'original-only': {
    id: 'original-only',
    label: 'Original only',
    description: 'Keep the downloaded bytes as-is. Reader generates sizes on demand.',
    storeOriginal: true,
    variantWidths: [],
    reencodeOriginalAsWebp: false,
    quality: DEFAULT_QUALITY
  },
  'original-plus-800': {
    id: 'original-plus-800',
    label: 'Original + 800w',
    description: 'Keep the source file and one Standard-width WebP variant.',
    storeOriginal: true,
    variantWidths: [800],
    reencodeOriginalAsWebp: false,
    quality: DEFAULT_QUALITY
  },
  'webp-full': {
    id: 'webp-full',
    label: 'WebP full-res only',
    description: 'Re-encode once to full-resolution WebP q80 (libwebp method 4).',
    storeOriginal: false,
    variantWidths: [],
    reencodeOriginalAsWebp: true,
    quality: DEFAULT_QUALITY
  },
  [currentWebpProfileId]: webpFullProfile(currentWebpProfileId, INGEST_WEBP_QUALITY, INGEST_WEBP_METHOD),
  'webp-q80-method6': webpFullProfile('webp-q80-method6', 80, 6),
  'webp-q83-method6': webpFullProfile('webp-q83-method6', 83, 6),
  'webp-q85-method6': webpFullProfile('webp-q85-method6', 85, 6),
  'webp-q90-method4': webpFullProfile('webp-q90-method4', 90, 4),
  'webp-q90-method5': webpFullProfile('webp-q90-method5', 90, 5),
  'webp-q90-method6': webpFullProfile('webp-q90-method6', 90, 6),
  'webp-800-only': {
    id: 'webp-800-only',
    label: 'WebP 800w only',
    description: 'Store a single 800w WebP. Smallest footprint; no full-res archive.',
    storeOriginal: false,
    variantWidths: [800],
    reencodeOriginalAsWebp: false,
    quality: DEFAULT_QUALITY
  }
}

export function isLocalIngestStorageDev(): boolean {
  return import.meta.dev && process.env.NODE_ENV !== 'test'
}

export function assertLocalIngestStorageDev(): void {
  if (!isLocalIngestStorageDev()) {
    throw new Error('Ingest storage benchmarks are only available in local dev')
  }
}

export function listIngestStorageProfiles(): IngestStorageProfileDef[] {
  return Object.values(BUILTIN_INGEST_STORAGE_PROFILES)
}

export function resolveIngestStorageProfiles(
  profileIds?: readonly string[]
): IngestStorageProfileDef[] {
  if (!profileIds || profileIds.length === 0) {
    return listIngestStorageProfiles()
  }

  return profileIds.map((profileId) => {
    const builtin = BUILTIN_INGEST_STORAGE_PROFILES[profileId as IngestStorageProfileId]
    if (builtin) {
      return builtin
    }
    throw new Error(`Unknown ingest storage profile: ${profileId}`)
  })
}

export function normalizeIngestStorageProfile(
  input: Partial<IngestStorageProfileDef> & { id: string }
): IngestStorageProfileDef {
  const quality = input.quality ?? DEFAULT_QUALITY
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
    throw new Error('quality must be an integer between 1 and 100')
  }

  return {
    id: input.id,
    label: input.label ?? input.id,
    description: input.description ?? 'Custom ingest storage profile',
    storeOriginal: input.storeOriginal ?? true,
    variantWidths: input.variantWidths ?? [],
    reencodeOriginalAsWebp: input.reencodeOriginalAsWebp ?? false,
    quality,
    method: input.method
  }
}

export async function applyIngestStorageProfile(
  originalBytes: ArrayBuffer,
  contentType: string,
  profile: IngestStorageProfileDef
): Promise<IngestStorageProfileResult> {
  const artifacts: IngestStorageArtifact[] = []

  if (profile.reencodeOriginalAsWebp) {
    const bytes = await encodeFullResWebp(
      originalBytes,
      contentType,
      profile.quality,
      profile.method
    )
    artifacts.push({
      suffix: 'full.webp',
      contentType: 'image/webp',
      bytes
    })
  } else if (profile.storeOriginal) {
    artifacts.push({
      suffix: `original.${extensionForContentType(contentType)}`,
      contentType,
      bytes: originalBytes
    })
  }

  for (const width of profile.variantWidths) {
    try {
      const bytes = await transformImageWidth(
        originalBytes,
        width,
        contentType,
        profile.quality as 60 | 70 | 80 | 90 | 100
      )
      artifacts.push({
        suffix: `${width}w.webp`,
        contentType: 'image/webp',
        bytes
      })
    } catch (error) {
      if (isImageCodecFallbackError(error)) {
        continue
      }
      throw error
    }
  }

  const totalBytes = artifacts.reduce((sum, artifact) => sum + artifact.bytes.byteLength, 0)

  return {
    profileId: profile.id,
    label: profile.label,
    artifacts,
    totalBytes
  }
}

export async function persistIngestStorageArtifacts(
  storage: StorageBucketBinding,
  basePrefix: string,
  result: IngestStorageProfileResult
): Promise<IngestStorageProfileResult> {
  const artifacts: IngestStorageArtifact[] = []

  for (const artifact of result.artifacts) {
    const r2Key = `${basePrefix}/${artifact.suffix}`
    await storage.put(r2Key, artifact.bytes, {
      httpMetadata: {
        contentType: artifact.contentType,
        cacheControl: 'private, max-age=0, no-store'
      }
    })
    artifacts.push({ ...artifact, r2Key })
  }

  return {
    ...result,
    artifacts
  }
}

export function buildIngestBenchmarkR2Prefix(runId: string, profileId: string, pageLabel: string): string {
  return `temp/ingest-benchmark/${runId}/${profileId}/${pageLabel}`
}

async function encodeFullResWebp(
  bytes: ArrayBuffer,
  contentType: string,
  quality: number,
  method?: number
): Promise<ArrayBuffer> {
  return sharp(bytes, { contentType })
    .webp({ quality, method })
    .toBuffer()
}

function extensionForContentType(contentType: string): string {
  const base = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  switch (base) {
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    case 'image/gif':
      return 'gif'
    case 'image/avif':
      return 'avif'
    default:
      return 'bin'
  }
}
