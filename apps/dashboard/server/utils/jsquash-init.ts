import { init as initJpegDecode } from '@jsquash/jpeg/decode'
import jpegDecWasm from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?module'
import { init as initPngDecode } from '@jsquash/png/decode'
import pngDecWasm from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm?module'
import { initResize } from '@jsquash/resize'
import resizeWasm from '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm?module'
import { init as initWebpDecode } from '@jsquash/webp/decode'
import { init as initWebpEncode } from '@jsquash/webp/encode'
import webpDecWasm from '@jsquash/webp/codec/dec/webp_dec.wasm?module'
import webpEncSimdWasm from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?module'
import webpEncWasm from '@jsquash/webp/codec/enc/webp_enc.wasm?module'
import { simd } from 'wasm-feature-detect'

/**
 * Cloudflare Workers cannot fetch sibling `.wasm` files via `import.meta.url`.
 * Static `?module` imports let Nitro/unwasm emit CompiledWasm modules and give
 * jSquash a `WebAssembly.Module` — not Vite 8's WASM ESM function exports.
 *
 * @see https://github.com/unjs/unwasm#module-compatibility
 * @see https://github.com/jamsinclair/jSquash/tree/main/examples/cloudflare-worker-esm-format
 */
let ready: Promise<void> | null = null

export function ensureJsquashInit(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const webpEncModule = (await simd()) ? webpEncSimdWasm : webpEncWasm

      await Promise.all([
        initJpegDecode(jpegDecWasm),
        initPngDecode(pngDecWasm),
        initWebpDecode(webpDecWasm),
        initWebpEncode(webpEncModule),
        initResize(resizeWasm)
      ])
    })()
  }
  return ready
}
