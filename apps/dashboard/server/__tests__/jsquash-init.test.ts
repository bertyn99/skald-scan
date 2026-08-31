import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { ensureJsquashInit } from '../utils/jsquash-init'
import { stubJsquashEmscriptenWasmUrls } from '../../build/jsquash-wasm'

const require = createRequire(import.meta.url)

describe('stubJsquashEmscriptenWasmUrls', () => {
  it('removes Emscripten new URL(.wasm, import.meta.url) so Vite 8 cannot emit a CF module import', () => {
    const jpegGlue = readFileSyncOrThrow('@jsquash/jpeg/codec/dec/mozjpeg_dec.js')
    expect(jpegGlue).toContain('new URL("mozjpeg_dec.wasm",import.meta.url)')
    expect(stubJsquashEmscriptenWasmUrls(jpegGlue)).not.toContain('new URL("mozjpeg_dec.wasm"')

    const pngGlue = readFileSyncOrThrow('@jsquash/png/codec/pkg/squoosh_png.js')
    expect(pngGlue).toContain("new URL('squoosh_png_bg.wasm', import.meta.url)")
    expect(stubJsquashEmscriptenWasmUrls(pngGlue)).not.toContain("new URL('squoosh_png_bg.wasm'")
  })
})

describe('jsquash-init', () => {
  it('statically imports codecs as WebAssembly.Module (?module), not via import(variable)', async () => {
    const src = await readFile(
      fileURLToPath(new URL('../utils/jsquash-init.ts', import.meta.url)),
      'utf8'
    )
    expect(src).toContain('.wasm?module')
    expect(src).not.toMatch(/import\(\s*specifier\s*\)/)
    expect(src).not.toContain('importWasmModule')
  })

  it('initializes jSquash with compiled wasm modules', async () => {
    await expect(ensureJsquashInit()).resolves.toBeUndefined()
  }, 30000)
})

function readFileSyncOrThrow(specifier: string): string {
  return readFileSync(require.resolve(specifier), 'utf8')
}
