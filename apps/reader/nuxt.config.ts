// https://nuxt.com/docs/api/configuration/nuxt-config
import alchemy from 'alchemy/cloudflare/nuxt'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@vueuse/nuxt'],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      htmlAttrs: {
        'data-theme': 'dark'
      },
      link: [{ rel: 'manifest', href: '/manifest.json' }]
    }
  },

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'dark',
    fallback: 'dark',
    classSuffix: '',
    storageKey: 'skald-color-mode'
  },

  runtimeConfig: {
    public: {
      dashboardUrl: 'http://localhost:3000',
      // Used by the proxy to reflect the request Origin for authenticated CORS.
      // Defaults to the deployed reader URL; override via NUXT_PUBLIC_READER_URL.
      readerUrl: process.env.NUXT_PUBLIC_READER_URL ?? ''
    }
  },

  routeRules: {
    '/api/**': {
      // CORS is applied per-request in server/api/proxy/[...].ts so the
      // Access-Control-Allow-Origin can reflect the request origin (not '*').
      cors: false
    }
  },

  compatibilityDate: '2025-01-15',

  nitro: {
    preset: 'cloudflare_module',
    cloudflare: alchemy()
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
