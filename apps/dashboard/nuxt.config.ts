// https://nuxt.com/docs/api/configuration/nuxt-config
import { jsquashEmscriptenWasmUrlPlugin, wasmAsModulePlugin } from './build/jsquash-wasm.ts'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/image', 'evlog/nuxt'],

  devtools: {
    enabled: true
  },

  // Public origin for `nuxt dev` / `dev:local`. Alchemy still proxies 3000.
  devServer: {
    host: 'localhost',
    port: 3000
  },

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'dark',
    fallback: 'dark'
  },

  runtimeConfig: {
    public: {
      // Canonical dashboard URL — used by the browser-side Better Auth client
      // so SSR fetches have an absolute origin to hit. Without this, the auth
      // middlewares throw "Failed to parse URL from /api/auth/get-session"
      // because Node fetch requires an absolute URL.
      // Override via NUXT_PUBLIC_DASHBOARD_URL or BETTER_AUTH_URL.
      dashboardUrl: process.env.NUXT_PUBLIC_DASHBOARD_URL
        ?? process.env.BETTER_AUTH_URL
        ?? 'http://localhost:3000'
    }
  },

  build: {
    transpile: [
      '@jsquash/jpeg',
      '@jsquash/png',
      '@jsquash/resize',
      '@jsquash/webp'
    ]
  },

  future: {
    compatibilityVersion: 5
  },

  compatibilityDate: '2026-05-01',

  // Do not set nitro.preset — Cloudflare.Website.Nuxt owns cloudflare_module.
  nitro: {
    typescript: {
      tsConfig: {
        exclude: ['../server/__tests__/**']
      }
    },
    experimental: {
      tasks: true,
      wasm: true
    },
    wasm: {
      // Production Worker: native `.wasm` import → CompiledWasm.
      // Dev override: `$development` + `nitro:config` set esmImport false so
      // Node 22 never ESM-loads Emscripten binaries (import module `"a"`).
      esmImport: true
    },
    storage: {
      cache: {
        driver: 'cloudflare-kv-binding',
        binding: 'CACHE'
      }
    },
    devStorage: {
      cache: {
        driver: 'memory'
      }
    },
    scheduledTasks: {
      '*/5 * * * *': ['admit-download-wave'],
      '*/30 * * * *': ['sync-chapters'],
      '15,45 * * * *': ['maintain-popularity'],
      '0 3 * * *': ['prune-processed-jobs']
    }
  },

  $development: {
    nitro: {
      wasm: {
        esmImport: false
      }
    }
  },

  vite: {
    // `?module` is unwasm's WebAssembly.Module suffix — Vite 8 has no
    // equivalent and would ESM-instantiate mozjpeg (import `"a"`).
    plugins: [wasmAsModulePlugin(), jsquashEmscriptenWasmUrlPlugin()],
    optimizeDeps: {
      exclude: [
        '@jsquash/jpeg',
        '@jsquash/png',
        '@jsquash/resize',
        '@jsquash/webp'
      ]
    }
  },

  hooks: {
    // nitro:config runs before unwasm is instantiated (nitro:init is too late).
    'nitro:config'(nitroConfig) {
      if (!nitroConfig.dev) {
        return
      }
      const wasm = typeof nitroConfig.wasm === 'object' && nitroConfig.wasm
        ? nitroConfig.wasm
        : {}
      nitroConfig.wasm = { ...wasm, esmImport: false }
    },
    'nitro:init'(nitro) {
      nitro.hooks.hook('rollup:before', (_nitro, config) => {
        const plugins = [jsquashEmscriptenWasmUrlPlugin()]
        if (_nitro.options.dev) {
          plugins.unshift(wasmAsModulePlugin())
        }
        if (Array.isArray(config.plugins)) {
          config.plugins.unshift(...plugins)
          return
        }
        config.plugins = config.plugins ? [...plugins, config.plugins] : plugins
      })
    }
  },

  eslint: {
    config: {
      autoInit: false,
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  },

  evlog: {
    env: { service: 'skald-scan-dashboard' },
    include: ['/api/**']
  },

  image: {
    domains: ['uploads.mangadex.org'],
    provider: 'none'
  }
})
