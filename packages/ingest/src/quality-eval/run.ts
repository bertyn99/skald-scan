import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { INGEST_WEBP_METHOD, INGEST_WEBP_QUALITY } from '@skald-scan/shared'

import { fetchSourcePageImage } from '../utils/cover.ts'
import { getSources } from '../utils/sources.ts'
import { finitePsnr } from './metrics.ts'
import { encodeAndScoreVariant, webpProfileId } from './score.ts'
import { writeQualityEvalGallery } from './gallery.ts'

export const DEFAULT_EVAL_QUALITIES = [70, 72, 74, 76, 78, 80] as const
export const DEFAULT_EVAL_METHOD = 6
export const DEFAULT_EVAL_OUTPUT_DIR = '.tmp/ingest-quality-eval'
export const DEFAULT_EVAL_PAGES_PER_CHAPTER = 4
export const MAX_EVAL_CHAPTERS = 8
export const MAX_EVAL_PAGES_PER_CHAPTER = 10

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

export type QualityEvalArgs = {
  inputDir: string
  chapters: SourceChapterRef[]
  pages: number
  outputDir: string
  qualities: number[]
  method: number
  skipSsimulacra2: boolean
  help: boolean
}

export type QualityEvalVariant = {
  profileId: string
  quality: number
  method: number
  bytes: number
  psnr: number
  ssim: number
  ssimulacra2: number | null
}

export type QualityEvalImageResult = {
  image: string
  sourceBytes: number
  variants: QualityEvalVariant[]
}

export type QualityEvalSummary = {
  profileId: string
  quality: number
  method: number
  avgBytes: number
  avgPsnr: number
  avgSsim: number
  avgSsimulacra2: number | null
  bytesRatioVsBaseline: number | null
  ssimDeltaVsBaseline: number | null
}

export type QualityEvalResult = {
  encoder: 'jsquash-webp'
  method: number
  qualities: number[]
  ssimulacra2: 'scored' | 'skipped' | 'missing'
  chapters: string[]
  images: QualityEvalImageResult[]
  summary: QualityEvalSummary[]
  outputDir: string
  galleryPath: string
  markdown: string
}

export type SourceChapterRef = {
  sourceId: string
  sourceChapterId: string
}

export function parseChapterArg(raw: string): SourceChapterRef {
  const separator = raw.indexOf(':')
  const sourceId = separator === -1 ? '' : raw.slice(0, separator)
  const sourceChapterId = separator === -1 ? '' : raw.slice(separator + 1)
  if (!sourceId || !sourceChapterId) {
    throw new Error(`invalid --chapter '${raw}' (expected <sourceId>:<sourceChapterId>)`)
  }
  return { sourceId, sourceChapterId }
}

export function chapterFileStem(chapter: SourceChapterRef): string {
  const sanitize = (value: string) => value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${sanitize(chapter.sourceId)}-${sanitize(chapter.sourceChapterId)}`
}

export function chapterPageFileName(chapter: SourceChapterRef, pageNumber: number, contentType: string): string {
  const page = String(pageNumber).padStart(3, '0')
  return `${chapterFileStem(chapter)}-p${page}.${extensionForContentType(contentType)}`
}

function extensionForContentType(contentType: string): string {
  const bare = contentType.split(';')[0]!.trim().toLowerCase()
  if (bare === 'image/png') return 'png'
  if (bare === 'image/webp') return 'webp'
  if (bare === 'image/jpeg' || bare === 'image/jpg') return 'jpg'
  return 'img'
}

function readFlagValue(argv: string[], index: number, flag: string): { value: string, next: number } {
  const inline = argv[index]
  if (inline && inline !== flag && inline.startsWith(`${flag}=`)) {
    return { value: inline.slice(flag.length + 1), next: index }
  }
  const value = argv[index + 1]
  if (!value || value.startsWith('-')) {
    throw new Error(`${flag} requires a value`)
  }
  return { value, next: index + 1 }
}

function parseQualities(raw: string): number[] {
  const qualities = raw.split(',').map((part) => {
    const quality = Number(part.trim())
    if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
      throw new Error(`invalid quality '${part.trim()}' (expected integers 1–100)`)
    }
    return quality
  })
  if (qualities.length === 0) {
    throw new Error('--qualities requires at least one value')
  }
  return qualities
}

export function parseQualityEvalArgs(argv: string[]): QualityEvalArgs {
  const options: QualityEvalArgs = {
    inputDir: '',
    chapters: [],
    pages: DEFAULT_EVAL_PAGES_PER_CHAPTER,
    outputDir: DEFAULT_EVAL_OUTPUT_DIR,
    qualities: [...DEFAULT_EVAL_QUALITIES],
    method: DEFAULT_EVAL_METHOD,
    skipSsimulacra2: false,
    help: false
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!
    if (arg === '--') {
      continue
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true
      continue
    }
    if (arg === '--skip-ssimulacra2') {
      options.skipSsimulacra2 = true
      continue
    }
    if (arg === '--chapter' || arg.startsWith('--chapter=')) {
      const parsed = readFlagValue(argv, i, arg.startsWith('--chapter=') ? '--chapter' : arg)
      options.chapters.push(parseChapterArg(parsed.value))
      i = parsed.next
      continue
    }
    if (arg === '--pages' || arg.startsWith('--pages=')) {
      const parsed = readFlagValue(argv, i, arg.startsWith('--pages=') ? '--pages' : arg)
      const pages = Number(parsed.value)
      if (!Number.isInteger(pages) || pages < 1 || pages > MAX_EVAL_PAGES_PER_CHAPTER) {
        throw new Error(`--pages must be an integer 1–${MAX_EVAL_PAGES_PER_CHAPTER}`)
      }
      options.pages = pages
      i = parsed.next
      continue
    }
    if (arg === '--input' || arg === '-i' || arg.startsWith('--input=')) {
      const flag = arg.startsWith('--input=') ? '--input' : arg
      const parsed = readFlagValue(argv, i, flag)
      options.inputDir = parsed.value
      i = parsed.next
      continue
    }
    if (arg === '--out' || arg === '-o' || arg.startsWith('--out=')) {
      const flag = arg.startsWith('--out=') ? '--out' : arg
      const parsed = readFlagValue(argv, i, flag)
      options.outputDir = parsed.value
      i = parsed.next
      continue
    }
    if (arg === '--qualities' || arg.startsWith('--qualities=')) {
      const parsed = readFlagValue(argv, i, arg.startsWith('--qualities=') ? '--qualities' : arg)
      options.qualities = parseQualities(parsed.value)
      i = parsed.next
      continue
    }
    if (arg === '--method' || arg.startsWith('--method=')) {
      const parsed = readFlagValue(argv, i, arg.startsWith('--method=') ? '--method' : arg)
      const method = Number(parsed.value)
      if (!Number.isInteger(method) || method < 0 || method > 6) {
        throw new Error('--method must be an integer 0–6')
      }
      options.method = method
      i = parsed.next
      continue
    }
    throw new Error(`Unknown argument: ${arg}`)
  }

  if (options.chapters.length > MAX_EVAL_CHAPTERS) {
    throw new Error(`--chapter supports at most ${MAX_EVAL_CHAPTERS} entries`)
  }
  if (!options.help && options.chapters.length > 0 && options.inputDir) {
    throw new Error('Use either --input <dir> or --chapter, not both')
  }
  if (!options.help && !options.inputDir && options.chapters.length === 0) {
    throw new Error('Provide --input <dir> or --chapter <sourceId>:<sourceChapterId>')
  }
  return options
}

export function qualityEvalHelp(): string {
  return [
    'Score jSquash WebP encodes against source pages (PSNR, SSIM, optional SSIMULACRA2).',
    '',
    'Usage:',
    '  pnpm ingest:quality-eval -- --input ./corpus [--qualities 70,72,74,76,78,80] [--method 6]',
    '  pnpm ingest:quality-eval -- --chapter mangapill:2-10001000/one-piece-chapter-1 \\',
    '      --chapter weebcentral:01J76XZ1QDFRDC0P7P0ETJA6FT --pages 4',
    '',
    'Chapters fetch live pages via @skald-scan/sources (repeat --chapter, up to 8;',
    '--pages 1-10 per chapter, default 4). Raw downloads land in <out>/corpus and can',
    'be rerun offline with --input.',
    '',
    'SSIMULACRA2: install the Cloudinary binary and keep it on PATH, or set SSIMULACRA2_BIN.',
    '(Fork alternative: cargo install --path packages/ingest/tools/ssimulacra2 — see its README.)',
    'Without it, the harness still writes PSNR + SSIM + size.'
  ].join('\n')
}

function contentTypeForPath(fileName: string): string {
  switch (extname(fileName).toLowerCase()) {
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    default:
      return 'application/octet-stream'
  }
}

async function listInputImages(inputDir: string): Promise<string[]> {
  const entries = await readdir(inputDir, { withFileTypes: true })
  const files = entries
    .filter(entry => entry.isFile() && IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase()))
    .map(entry => entry.name)
    .sort()
  if (files.length === 0) {
    throw new Error(`No PNG/JPEG/WebP files in ${inputDir}`)
  }
  return files
}

/**
 * Fetch live pages for `--chapter` mode (mirrors the ingest benchmark's source
 * chapter list): list pages via getSources(), download each with provider
 * headers, and write the untouched source bytes into `<outputDir>/corpus`.
 */
export async function fetchSourceChapterPages(input: {
  chapters: SourceChapterRef[]
  pages: number
  outputDir: string
}): Promise<string> {
  const corpusDir = join(input.outputDir, 'corpus')
  await mkdir(corpusDir, { recursive: true })

  for (const chapter of input.chapters) {
    const pagesData = await getSources().pages(chapter.sourceId, chapter.sourceChapterId)
    if (pagesData.length === 0) {
      throw new Error(`Source returned no pages for ${chapter.sourceId}:${chapter.sourceChapterId}`)
    }
    for (const [index, page] of pagesData.slice(0, input.pages).entries()) {
      const asset = await fetchSourcePageImage(page.url)
      const fileName = chapterPageFileName(chapter, index + 1, asset.contentType)
      await writeFile(join(corpusDir, fileName), Buffer.from(asset.buffer))
      console.log(`fetched ${chapter.sourceId}:${chapter.sourceChapterId} page ${index + 1} → ${fileName} (${asset.buffer.byteLength} bytes)`)
    }
  }
  return corpusDir
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function summarizeQualityEval(images: QualityEvalImageResult[]): QualityEvalSummary[] {
  if (images.length === 0) {
    return []
  }

  const profileIds: string[] = []
  const seen = new Set<string>()
  for (const image of images) {
    for (const variant of image.variants) {
      if (!seen.has(variant.profileId)) {
        seen.add(variant.profileId)
        profileIds.push(variant.profileId)
      }
    }
  }

  const baselineId = webpProfileId(INGEST_WEBP_QUALITY, INGEST_WEBP_METHOD)
  const summaries = profileIds.map((profileId) => {
    const variants = images.map((image) => {
      const match = image.variants.find(variant => variant.profileId === profileId)
      if (!match) {
        throw new Error(`Missing profile ${profileId} on ${image.image}`)
      }
      return match
    })
    const ssimulacraValues = variants
      .map(variant => variant.ssimulacra2)
      .filter((value): value is number => value != null)
    return {
      profileId,
      quality: variants[0]!.quality,
      method: variants[0]!.method,
      avgBytes: Math.round(average(variants.map(variant => variant.bytes))),
      avgPsnr: Number(average(variants.map(variant => finitePsnr(variant.psnr))).toFixed(2)),
      avgSsim: Number(average(variants.map(variant => variant.ssim)).toFixed(4)),
      avgSsimulacra2: ssimulacraValues.length === variants.length
        ? Number(average(ssimulacraValues).toFixed(2))
        : null
    }
  })

  const baseline = summaries.find(item => item.profileId === baselineId)

  return summaries.map((item) => {
    if (!baseline || item.profileId === baselineId) {
      return {
        ...item,
        bytesRatioVsBaseline: null,
        ssimDeltaVsBaseline: null
      }
    }
    return {
      ...item,
      bytesRatioVsBaseline: baseline.avgBytes === 0
        ? null
        : Number((item.avgBytes / baseline.avgBytes).toFixed(3)),
      ssimDeltaVsBaseline: Number((item.avgSsim - baseline.avgSsim).toFixed(4))
    }
  })
}

export function renderQualityEvalMarkdown(result: Omit<QualityEvalResult, 'markdown' | 'galleryPath'> & { galleryPath?: string }): string {
  const sourceLine = result.chapters.length > 0
    ? `Source chapters: ${result.chapters.join(', ')}.`
    : ''
  const header = '| Profile | Avg bytes | vs prod | Avg SSIM | Δ SSIM vs prod | Avg PSNR | SSIMULACRA2 |'
  const divider = '|---|---:|---:|---:|---:|---:|---:|'
  const rows = result.summary.map((item) => {
    const vsBytes = item.bytesRatioVsBaseline == null ? '—' : item.bytesRatioVsBaseline.toFixed(3)
    const vsSsim = item.ssimDeltaVsBaseline == null
      ? '—'
      : `${item.ssimDeltaVsBaseline >= 0 ? '+' : ''}${item.ssimDeltaVsBaseline.toFixed(4)}`
    const ssimulacra = item.avgSsimulacra2 == null ? '—' : item.avgSsimulacra2.toFixed(2)
    return `| ${item.profileId} | ${item.avgBytes} | ${vsBytes} | ${item.avgSsim.toFixed(4)} | ${vsSsim} | ${item.avgPsnr.toFixed(2)} | ${ssimulacra} |`
  })
  return [
    `# jSquash WebP quality eval`,
    '',
    `Encoder: ${result.encoder} method ${result.method}. SSIMULACRA2: ${result.ssimulacra2}.`,
    sourceLine,
    '',
    header,
    divider,
    ...rows,
    '',
    result.galleryPath ? `Gallery: ${result.galleryPath}` : ''
  ].filter(line => line !== undefined).join('\n')
}

export async function runQualityEval(options: QualityEvalArgs): Promise<QualityEvalResult> {
  // Drop the previous run's gallery images so runs with different corpora
  // don't accumulate stale files next to the fresh report.
  await rm(join(options.outputDir, 'images'), { recursive: true, force: true })
  let inputDir = options.inputDir
  if (options.chapters.length > 0) {
    inputDir = await fetchSourceChapterPages({
      chapters: options.chapters,
      pages: options.pages,
      outputDir: options.outputDir
    })
  }
  const files = await listInputImages(inputDir)
  const images: QualityEvalImageResult[] = []
  let ssimulacra2: QualityEvalResult['ssimulacra2'] = options.skipSsimulacra2 ? 'skipped' : 'missing'

  for (const fileName of files) {
    const sourceBytes = await readFile(join(inputDir, fileName))
    const contentType = contentTypeForPath(fileName)
    const buffer = sourceBytes.buffer.slice(
      sourceBytes.byteOffset,
      sourceBytes.byteOffset + sourceBytes.byteLength
    )
    const variants: QualityEvalVariant[] = []
    const encodedByProfile = new Map<string, ArrayBuffer>()

    for (const quality of options.qualities) {
      const { encoded, score } = await encodeAndScoreVariant(
        buffer,
        contentType,
        quality,
        options.method,
        options.skipSsimulacra2
      )
      if (score.ssimulacra2 != null) {
        ssimulacra2 = 'scored'
      }
      encodedByProfile.set(score.profileId, encoded)
      variants.push(score)
    }

    images.push({
      image: fileName,
      sourceBytes: buffer.byteLength,
      variants
    })
    await writeQualityEvalGalleryPage({
      outputDir: options.outputDir,
      fileName,
      source: buffer,
      encodedByProfile,
      variants
    })
  }

  const summary = summarizeQualityEval(images)
  const outputDir = options.outputDir
  await mkdir(outputDir, { recursive: true })
  const galleryPath = await writeQualityEvalGallery({
    outputDir,
    images,
    summary
  })

  const result: QualityEvalResult = {
    encoder: 'jsquash-webp',
    method: options.method,
    qualities: options.qualities,
    ssimulacra2,
    chapters: options.chapters.map(chapter => `${chapter.sourceId}:${chapter.sourceChapterId}`),
    images,
    summary,
    outputDir,
    galleryPath,
    markdown: ''
  }
  result.markdown = renderQualityEvalMarkdown(result)

  await writeFile(join(outputDir, 'report.json'), JSON.stringify(result, psnrReplacer, 2))
  await writeFile(join(outputDir, 'report.md'), result.markdown)
  return result
}

function psnrReplacer(_key: string, value: unknown): unknown {
  return value === Number.POSITIVE_INFINITY ? null : value
}

async function writeQualityEvalGalleryPage(input: {
  outputDir: string
  fileName: string
  source: ArrayBuffer
  encodedByProfile: Map<string, ArrayBuffer>
  variants: QualityEvalVariant[]
}): Promise<void> {
  const imagesDir = join(input.outputDir, 'images')
  await mkdir(imagesDir, { recursive: true })
  const stem = input.fileName.replace(/\.[^.]+$/, '')
  const sourceExt = extname(input.fileName).slice(1) || 'bin'
  await writeFile(join(imagesDir, `${stem}-original.${sourceExt}`), Buffer.from(input.source))
  for (const variant of input.variants) {
    const encoded = input.encodedByProfile.get(variant.profileId)
    if (!encoded) {
      continue
    }
    await writeFile(join(imagesDir, `${stem}-${variant.profileId}.webp`), Buffer.from(encoded))
  }
}
