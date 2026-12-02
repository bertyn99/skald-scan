import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { init as initJpegDecode } from '@jsquash/jpeg/decode'
import { init as initPngDecode } from '@jsquash/png/decode'
import { init as initWebpDecode } from '@jsquash/webp/decode'
import { init as initWebpEncode } from '@jsquash/webp/encode'
import { simd } from 'wasm-feature-detect'

/**
 * Node / Coolify jSquash init. Compiles codec WASM from disk so tsx never
 * loads `*.wasm` as an ESM module (Node 22 + Emscripten `"a"` import).
 * Do not use `jsquash-init.ts` (`?module`) from the Hono process.
 */
const require = createRequire(import.meta.url)

let ready: Promise<void> | null = null

function resolvePackageFile(pkg: string, relative: string): string {
  try {
    return require.resolve(`${pkg}/${relative}`)
  } catch {
    return join(dirname(require.resolve(`${pkg}/package.json`)), relative)
  }
}

async function compileWasm(pkg: string, relative: string): Promise<WebAssembly.Module> {
  const bytes = await readFile(resolvePackageFile(pkg, relative))
  return WebAssembly.compile(bytes)
}

export function ensureNodeJsquashInit(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const webpEncRelative = (await simd())
        ? 'codec/enc/webp_enc_simd.wasm'
        : 'codec/enc/webp_enc.wasm'

      const [jpegMod, pngMod, webpDecMod, webpEncMod] = await Promise.all([
        compileWasm('@jsquash/jpeg', 'codec/dec/mozjpeg_dec.wasm'),
        compileWasm('@jsquash/png', 'codec/pkg/squoosh_png_bg.wasm'),
        compileWasm('@jsquash/webp', 'codec/dec/webp_dec.wasm'),
        compileWasm('@jsquash/webp', webpEncRelative)
      ])
      await Promise.all([
        initJpegDecode(jpegMod),
        initPngDecode(pngMod),
        initWebpDecode(webpDecMod),
        initWebpEncode(webpEncMod)
      ])
    })().catch((err) => {
      ready = null
      throw err
    })
  }
  return ready
}

export function isNodeJsquashReady(): boolean {
  return ready !== null
}

/** After a WASM trap the module can be poisoned; next encode must re-init. */
export function resetNodeJsquashInit(): void {
  ready = null
}
