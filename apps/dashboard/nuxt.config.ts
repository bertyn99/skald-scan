// https://nuxt.com/docs/api/configuration/nuxt-config
import { jsquashEmscriptenWasmUrlPlugin } from './build/jsquash-wasm.ts'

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

  vite: {
    plugins: [jsquashEmscriptenWasmUrlPlugin()],
    assetsInclude: ['**/*.wasm'],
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
    'nitro:init'(nitro) {
      nitro.hooks.hook('rollup:before', (_nitro, config) => {
        const plugin = jsquashEmscriptenWasmUrlPlugin()
        if (Array.isArray(config.plugins)) {
          config.plugins.unshift(plugin)
          return
        }
        config.plugins = config.plugins ? [plugin, config.plugins] : [plugin]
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
