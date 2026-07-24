// https://nuxt.com/docs/api/configuration/nuxt-config
import alchemy from 'alchemy/cloudflare/nuxt'

const siteUrl
  = process.env.NUXT_SITE_URL
    || process.env.NUXT_PUBLIC_READER_URL
    || process.env.READER_URL
    || 'http://localhost:3001'

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@vueuse/nuxt', '@nuxtjs/seo'],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      htmlAttrs: {
        'data-theme': 'dark',
        'lang': 'en'
      },
      link: [{ rel: 'manifest', href: '/manifest.json' }]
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
      sitemap: { priority: 0.6, changefreq: 'weekly' }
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
  // Public catalog pages (/ , /browse, /search, /manga/**) remain crawlable when indexable.
  robots: {
    disallow: ['/api/proxy', '/api/pages', '/auth', '/library', '/shelf', '/read']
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
    exclude: ['/api/**', '/auth/**', '/library/**', '/shelf/**', '/read/**'],
    sources: ['/api/__sitemap__/urls']
  }
})
