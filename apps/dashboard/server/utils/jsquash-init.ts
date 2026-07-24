import { init as initJpegDecode } from '@jsquash/jpeg/decode'
import { init as initPngDecode } from '@jsquash/png/decode'
import { initResize } from '@jsquash/resize'
import { init as initWebpDecode } from '@jsquash/webp/decode'
import { init as initWebpEncode } from '@jsquash/webp/encode'
import { simd } from 'wasm-feature-detect'

/**
 * Cloudflare Workers (and Nitro's CF dev proxy) cannot fetch sibling `.wasm` files
 * via `import.meta.url`. jSquash codecs must be bootstrapped with bundled modules.
 *
 * @see https://github.com/jamsinclair/jSquash/tree/main/examples/cloudflare-worker-esm-format
 */
let ready: Promise<void> | null = null

const isCloudflareWorker = (): boolean => {
  const cachesBinding = (globalThis as {
    caches?: { default?: CacheStorage }
  }).caches

  return (
    typeof ServiceWorkerGlobalScope !== 'undefined'
    && typeof cachesBinding?.default !== 'undefined'
  )
}

const isNodeRuntime = (): boolean => (
  typeof process === 'object'
  && process.release?.name === 'node'
  && !isCloudflareWorker()
)

async function loadWasmFromPackage(packagePath: string): Promise<WebAssembly.Module> {
  const { readFile } = await import('node:fs/promises')
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  const filePath = require.resolve(packagePath)
  return WebAssembly.compile(await readFile(filePath))
}

async function importWasmModule(specifier: string): Promise<WebAssembly.Module> {
  const loaded = await import(specifier) as { default?: WebAssembly.Module }
  if (loaded.default) {
    return loaded.default
  }
  return loaded as unknown as WebAssembly.Module
}

async function loadBundledWasmModules(): Promise<{
  jpegDecWasm: WebAssembly.Module
  pngDecWasm: WebAssembly.Module
  webpDecWasm: WebAssembly.Module
  webpEncSimdWasm: WebAssembly.Module
  webpEncWasm: WebAssembly.Module
  resizeWasm: WebAssembly.Module
}> {
  const [
    jpegDecWasm,
    pngDecWasm,
    webpDecWasm,
    webpEncSimdWasm,
    webpEncWasm,
    resizeWasm,
  ] = await Promise.all([
    importWasmModule('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'),
    importWasmModule('@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
    importWasmModule('@jsquash/webp/codec/dec/webp_dec.wasm'),
    importWasmModule('@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
    importWasmModule('@jsquash/webp/codec/enc/webp_enc.wasm'),
    importWasmModule('@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm'),
  ])

  return {
    jpegDecWasm,
    pngDecWasm,
    webpDecWasm,
    webpEncSimdWasm,
    webpEncWasm,
    resizeWasm,
  }
}

async function loadWasmModules(): Promise<{
  jpegDecWasm: WebAssembly.Module
  pngDecWasm: WebAssembly.Module
  webpDecWasm: WebAssembly.Module
  webpEncSimdWasm: WebAssembly.Module
  webpEncWasm: WebAssembly.Module
  resizeWasm: WebAssembly.Module
}> {
  if (isNodeRuntime()) {
    const [
      jpegDecWasm,
      pngDecWasm,
      webpDecWasm,
      webpEncSimdWasm,
      webpEncWasm,
      resizeWasm,
    ] = await Promise.all([
      loadWasmFromPackage('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'),
      loadWasmFromPackage('@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
      loadWasmFromPackage('@jsquash/webp/codec/dec/webp_dec.wasm'),
      loadWasmFromPackage('@jsquash/webp/codec/enc/webp_enc_simd.wasm'),
      loadWasmFromPackage('@jsquash/webp/codec/enc/webp_enc.wasm'),
      loadWasmFromPackage('@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm'),
    ])

    return {
      jpegDecWasm,
      pngDecWasm,
      webpDecWasm,
      webpEncSimdWasm,
      webpEncWasm,
      resizeWasm,
    }
  }

  return loadBundledWasmModules()
}

export function ensureJsquashInit(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const {
        jpegDecWasm,
        pngDecWasm,
        webpDecWasm,
        webpEncSimdWasm,
        webpEncWasm,
        resizeWasm,
      } = await loadWasmModules()
      const webpEncModule = (await simd()) ? webpEncSimdWasm : webpEncWasm

      await Promise.all([
        initJpegDecode(jpegDecWasm),
        initPngDecode(pngDecWasm),
        initWebpDecode(webpDecWasm),
        initWebpEncode(webpEncModule),
        initResize(resizeWasm),
      ])
    })()
  }
  return ready
}
