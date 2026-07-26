// https://nuxt.com/docs/api/configuration/nuxt-config
import alchemy from 'alchemy/cloudflare/nuxt'

const siteUrl
  = process.env.NUXT_SITE_URL
    || process.env.NUXT_PUBLIC_READER_URL
    || process.env.READER_URL
    || 'http://localhost:3001'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@vueuse/nuxt', '@nuxtjs/seo', '@vite-pwa/nuxt'],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      htmlAttrs: {
        'data-theme': 'dark',
        'lang': 'en'
      }
    }
  },

  pwa: {
    strategies: 'injectManifest',
    srcDir: '.',
    filename: 'sw.ts',
    registerType: 'prompt',
    manifest: {
      name: 'Skald Scan Reader',
      short_name: 'Skald',
      description: 'Self-hosted manga reader with offline downloads',
      theme_color: '#f59e0b',
      background_color: '#131316',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png'
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any'
        },
        {
          src: '/icon-512-maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ]
    },
    client: {
      installPrompt: true
    },
    injectManifest: {
      globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}']
    },
    devOptions: {
      enabled: true
    }
  },

  css: ['~/assets/css/main.css'],

  site: {
    url: siteUrl,
    name: 'Skald Scan',
    description: 'Self-hosted manga archive. Fast pages, offline cache, and a HUD that stays out of the way.',
    defaultLocale: 'en',
    indexable: process.env.NUXT_SITE_ENV === 'production'
  },

  colorMode: {
    preference: 'dark',
    fallback: 'dark',
    classSuffix: '',
    storageKey: 'skald-color-mode'
  },

  runtimeConfig: {
    public: {
      dashboardUrl: process.env.NUXT_PUBLIC_DASHBOARD_URL
        ?? process.env.BETTER_AUTH_URL
        ?? 'http://localhost:3000',
      // Used by the proxy to reflect the request Origin for authenticated CORS.
      // Defaults to the deployed reader URL; override via NUXT_PUBLIC_READER_URL.
      readerUrl: process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? siteUrl
    }
  },

  routeRules: {
    '/api/**': {
      // CORS is applied per-request in server/api/proxy/[...].ts so the
      // Access-Control-Allow-Origin can reflect the request origin (not '*').
      cors: false,
      robots: false
    },
    '/auth/**': {
      robots: 'noindex, nofollow'
    },
    '/library': {
      robots: 'noindex, nofollow'
    },
    '/shelf': {
      robots: 'noindex, nofollow'
    },
    '/downloads': {
      robots: 'noindex, nofollow'
    },
    '/profile': {
      robots: 'noindex, nofollow'
    },
    '/read/**': {
      robots: 'noindex, nofollow'
    },
    '/': {
      sitemap: { priority: 1, changefreq: 'daily' }
    },
    '/browse': {
      sitemap: { priority: 0.9, changefreq: 'daily' }
    },
    '/search': {
      redirect: { to: '/browse', statusCode: 301 }
    },
    '/manga/**': {
      sitemap: { priority: 0.8, changefreq: 'weekly' }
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
  },

  // Avoid build-time crawl of localhost/proxy routes in CI and Cloudflare builds.
  linkChecker: {
    enabled: false
  },

  // Dynamic OG generation (Satori) is heavy on Workers; use cover URLs via useSeoMeta instead.
  ogImage: {
    enabled: false
  },

  // Personal, auth, API proxy/pages, and chapter-reader surfaces stay out of the index.
  // Public catalog pages (/ , /browse, /manga/**) remain crawlable when indexable.
  robots: {
    disallow: ['/api/proxy', '/api/pages', '/auth', '/library', '/shelf', '/downloads', '/profile', '/read']
  },

  schemaOrg: {
    identity: {
      type: 'Organization',
      name: 'Skald Scan',
      logo: '/ember-raven-logo-v6.svg',
      url: siteUrl
    }
  },

  seo: {
    meta: {
      twitterCard: 'summary_large_image'
    }
  },

  sitemap: {
    exclude: ['/api/**', '/auth/**', '/library/**', '/shelf/**', '/downloads/**', '/profile/**', '/read/**'],
    sources: ['/api/__sitemap__/urls']
  }
})
