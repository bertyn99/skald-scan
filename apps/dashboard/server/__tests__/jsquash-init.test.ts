import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { ensureJsquashInit } from '../utils/jsquash-init'
import {
  isWasmModuleSpecifier,
  stubJsquashEmscriptenWasmUrls,
  wasmAsModulePlugin
} from '../../build/jsquash-wasm'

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

describe('wasmAsModulePlugin', () => {
  it('treats only ?module specifiers as WebAssembly.Module (unwasm contract)', () => {
    expect(isWasmModuleSpecifier('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?module')).toBe(true)
    expect(isWasmModuleSpecifier('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm')).toBe(false)
  })

  it('loads mozjpeg as WebAssembly.Module without Node ESM-importing the binary', async () => {
    const plugin = wasmAsModulePlugin()
    const importer = fileURLToPath(new URL('../utils/jsquash-init.ts', import.meta.url))
    const id = await plugin.resolveId.handler(
      '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?module',
      importer
    )
    expect(id).toContain('virtual:jsquash-wasm')
    const code = await plugin.load.handler(id as string)
    expect(code).toContain('export default new WebAssembly.Module')
    expect(code).not.toContain('import(')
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
