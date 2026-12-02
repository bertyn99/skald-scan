// https://nuxt.com/docs/api/configuration/nuxt-config
import { UserRole } from '@skald-scan/shared'
import { DASHBOARD_SCHEDULED_TASKS } from '../../infra/dashboard-scheduled.ts'
import { jsquashEmscriptenWasmUrlPlugin, wasmAsModulePlugin } from './build/jsquash-wasm.ts'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/image', '@nuxtjs/better-auth', 'evlog/nuxt'],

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
      // Public origin for @nuxtjs/better-auth (baseURL). Required in production
      // Workers — the module does not infer Host. Override via NUXT_PUBLIC_SITE_URL
      // or BETTER_AUTH_URL. Alchemy sets NUXT_PUBLIC_SITE_URL from BETTER_AUTH_URL.
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL
        ?? process.env.BETTER_AUTH_URL
        ?? 'http://localhost:3000',
      // Canonical dashboard URL — used by media/CDN helpers and as a fallback
      // for the Better Auth client. Override via NUXT_PUBLIC_DASHBOARD_URL.
      dashboardUrl: process.env.NUXT_PUBLIC_DASHBOARD_URL
        ?? process.env.BETTER_AUTH_URL
        ?? 'http://localhost:3000'
    }
  },

  // Page navigation only. Do not set `'/**'` — Nitro auth middleware applies
  // those rules to app-owned `/api/**` and would 403 public catalog reads.
  // `'/'` is page meta on `pages/index.vue` (radix3 can prefix-match `/api`).
  // Handlers still call requireUserSession / requireAdminRole.
  routeRules: {
    '/auth/sign-in': { auth: { only: 'guest' } },
    '/auth/forbidden': { auth: false },
    '/library/**': { auth: { user: { role: UserRole.Admin } } },
    '/homepage/**': { auth: { user: { role: UserRole.Admin } } },
    '/upload': { auth: { user: { role: UserRole.Admin } } },
    '/import/**': { auth: { user: { role: UserRole.Admin } } },
    '/sources/**': { auth: { user: { role: UserRole.Admin } } },
    '/jobs/**': { auth: { user: { role: UserRole.Admin } } },
    '/inbox/**': { auth: { user: { role: UserRole.Admin } } },
    '/settings/**': { auth: { user: { role: UserRole.Admin } } },
    '/users/**': { auth: { user: { role: UserRole.Admin } } }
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
    scheduledTasks: DASHBOARD_SCHEDULED_TASKS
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
        const plugins: Array<ReturnType<typeof jsquashEmscriptenWasmUrlPlugin> | ReturnType<typeof wasmAsModulePlugin>> = [jsquashEmscriptenWasmUrlPlugin()]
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

  typescript: {
    nodeTsConfig: {
      compilerOptions: {
        module: 'esnext',
        moduleResolution: 'bundler',
        erasableSyntaxOnly: false
      }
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

  auth: {
    redirects: {
      login: '/auth/sign-in',
      guest: '/',
      authenticated: '/',
      logout: '/auth/sign-in'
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
