import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'

import type { RgbaRaster } from './metrics.ts'

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function parseSsimulacra2Stdout(text: string): number {
  const token = text.trim().split(/\s+/).filter(Boolean).at(-1)
  const value = Number(token)
  if (!token || !Number.isFinite(value)) {
    throw new Error(`ssimulacra2: unexpected output: ${text}`)
  }
  return value
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.byteLength)
  const crcInput = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(crcInput) >>> 0)
  return Buffer.concat([length, typeBuf, Buffer.from(data), crc])
}

export function encodePngRgba(raster: RgbaRaster): Buffer {
  const { width, height, data } = raster
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const dest = y * (stride + 1)
    raw[dest] = 0
    const src = y * stride
    raw.set(data.subarray(src, src + stride), dest + 1)
  }
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array())
  ])
}

function spawnSsimulacra2(bin: string, referencePath: string, candidatePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [referencePath, candidatePath], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('ssimulacra2 timed out'))
    }, 60_000)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) {
        resolve(stdout)
        return
      }
      reject(new Error(`ssimulacra2 exited ${code}: ${stderr || stdout}`))
    })
  })
}

let ssimulacra2Missing = false

// ENOENT: no candidate on PATH. ENOTDIR: a PATH entry is a file (WSL Win32 PATH
// leakage), which Node reports instead of ENOENT while scanning candidates.
const SSIMULACRA2_MISSING_CODES = new Set(['ENOENT', 'ENOTDIR'])

export function resolveSsimulacra2Bin(): string | null {
  if (ssimulacra2Missing) {
    return null
  }
  const fromEnv = process.env.SSIMULACRA2_BIN?.trim()
  if (fromEnv) {
    return fromEnv
  }
  return 'ssimulacra2'
}

export async function scoreSsimulacra2(
  reference: RgbaRaster,
  candidate: RgbaRaster,
  bin = resolveSsimulacra2Bin()
): Promise<number | null> {
  if (!bin) {
    return null
  }

  const dir = await mkdtemp(join(tmpdir(), 'skald-ssimulacra2-'))
  const referencePath = join(dir, 'reference.png')
  const candidatePath = join(dir, 'candidate.png')
  try {
    await writeFile(referencePath, encodePngRgba(reference))
    await writeFile(candidatePath, encodePngRgba(candidate))
    const stdout = await spawnSsimulacra2(bin, referencePath, candidatePath)
    return parseSsimulacra2Stdout(stdout)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error
      && SSIMULACRA2_MISSING_CODES.has(String(error.code))) {
      ssimulacra2Missing = true
      return null
    }
    throw error
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
