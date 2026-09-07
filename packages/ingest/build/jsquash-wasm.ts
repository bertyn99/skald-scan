import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Vite 8 rewrites `new URL("*.wasm", import.meta.url)` into a native module
 * import. jSquash's Emscripten glue contains that pattern; on Cloudflare it
 * becomes `import("server/chunks/nitro/@jsquash/...wasm")` without a matching
 * CompiledWasm module → "No such module".
 *
 * Init always receives a `WebAssembly.Module` (`*.wasm?module`), so the URL
 * is never fetched. Strip it before Vite/Rolldown see it.
 */
const EMSCRIPTEN_WASM_URL_RE
  = /new URL\(\s*["']([^"']+\.wasm)["']\s*,\s*import\.meta\.url\s*\)/g

const WASM_AS_MODULE_PREFIX = '\0virtual:jsquash-wasm/'

const wasmFileById = new Map<string, string>()
let wasmModuleSeq = 0

export function stubJsquashEmscriptenWasmUrls(code: string): string {
  return code.replace(EMSCRIPTEN_WASM_URL_RE, '{ href: "" }')
}

export function jsquashEmscriptenWasmUrlPlugin() {
  return {
    name: 'jsquash-emscripten-wasm-url',
    enforce: 'pre' as const,
    transform: {
      order: 'pre' as const,
      handler(code: string, id: string) {
        if (!id.includes('@jsquash') || !code.includes('.wasm')) {
          return
        }
        const next = stubJsquashEmscriptenWasmUrls(code)
        if (next === code) {
          return
        }
        return { code: next, map: null }
      }
    }
  }
}

/**
 * unwasm `?module` → `WebAssembly.Module` (what jSquash `init()` wants).
 *
 * Vite 8 WASM ESM and Node 22's experimental WASM loader both instantiate the
 * binary and resolve wasm import modules as JS specifiers. Emscripten names
 * that module `"a"` → `Cannot find package 'a'` from `.nuxt/dev/wasm/*.wasm`.
 *
 * Intercept `*.wasm?module` in Node bundlers (Vite, Vitest, Nitro-dev) so the
 * file is never loaded as an ES module. Cloudflare production keeps Nitro
 * `wasm.esmImport: true` (CompiledWasm native import).
 *
 * `resolveId` uses Rollup's `order: 'pre'` (Vite `enforce` is ignored by Nitro).
 *
 * @see https://github.com/unjs/unwasm#module-compatibility
 * @see https://vite.dev/guide/features.html#webassembly
 * @see https://nitro.build/config#wasm
 */
export function wasmAsModulePlugin() {
  return {
    name: 'wasm-as-module',
    enforce: 'pre' as const,
    resolveId: {
      order: 'pre' as const,
      async handler(source: string, importer: string | undefined) {
        if (!isWasmModuleSpecifier(source)) {
          return null
        }
        const bare = source.replace(/\?module$/, '')
        const file = resolveWasmFile(bare, importer)
        if (!file) {
          return null
        }
        const id = `${WASM_AS_MODULE_PREFIX}${wasmModuleSeq}.js`
        wasmModuleSeq += 1
        wasmFileById.set(id, file)
        return id
      }
    },
    load: {
      order: 'pre' as const,
      async handler(id: string) {
        const normalized = id.split('?')[0] ?? id
        const file = wasmFileById.get(id) ?? wasmFileById.get(normalized)
        if (!file) {
          return
        }
        const bytes = await readFile(file)
        return [
          `const bytes = Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}), (c) => c.charCodeAt(0))`,
          'export default new WebAssembly.Module(bytes)'
        ].join('\n')
      }
    }
  }
}

export function isWasmModuleSpecifier(source: string): boolean {
  return source.includes('.wasm?module')
}

function resolveWasmFile(specifier: string, importer: string | undefined): string | null {
  if (isAbsolute(specifier) && specifier.endsWith('.wasm')) {
    return specifier
  }
  const parent = importer
    ? (importer.startsWith('file:') ? importer : pathToFileURL(importer).href)
    : import.meta.url
  try {
    return createRequire(parent).resolve(specifier)
  } catch {
    return null
  }
}
