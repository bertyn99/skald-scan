// https://nuxt.com/docs/api/configuration/nuxt-config
const siteUrl
  = process.env.NUXT_SITE_URL
    || process.env.NUXT_PUBLIC_READER_URL
    || process.env.READER_URL
    || 'http://localhost:3001'

const umamiHost = (process.env.NUXT_PUBLIC_UMAMI_HOST ?? '').replace(/\/$/, '')
const umamiId = process.env.NUXT_PUBLIC_UMAMI_ID ?? ''

export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/image', '@vueuse/nuxt', '@nuxtjs/seo', '@nuxtjs/better-auth', '@vite-pwa/nuxt', 'nuxt-umami'],

  devtools: {
    enabled: true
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

  app: {
    head: {
      htmlAttrs: {
        'data-theme': 'dark',
        'lang': 'en'
      },
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      link: [
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }
      ],
      meta: [
        { name: 'theme-color', content: '#0A0A0B' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Skald' }
      ]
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
      readerUrl: process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? siteUrl,
      // Frontend origin for @nuxtjs/better-auth clientOnly (not the dashboard).
      // Auth requests use defineClientAuth({ baseURL: dashboardUrl }).
      siteUrl
    }
  },

  auth: {
    clientOnly: true,
    // Explicit unused path so onInstall does not scaffold server/auth.config.ts.
    serverConfig: 'server/auth.unused'
  },

  routeRules: {
    '/sw.js': {
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      }
    },
    '/manifest.webmanifest': {
      headers: {
        'Cache-Control': 'no-cache'
      }
    },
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
    '/search': {
      redirect: { to: '/browse', statusCode: 301 }
    }
  },

  future: {
    compatibilityVersion: 5
  },

  compatibilityDate: '2026-05-01',

  nitro: {
    typescript: {
      tsConfig: {
        exclude: ['../server/__tests__/**']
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

  // Avoid build-time crawl of localhost/proxy routes in CI and Cloudflare builds.
  linkChecker: {
    enabled: false
  },

  // Dynamic OG generation (Satori) is heavy on Workers; use cover URLs via useSeoMeta instead.
  ogImage: {
    enabled: false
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
      theme_color: '#0A0A0B',
      background_color: '#0A0A0B',
      display: 'standalone',
      display_override: ['standalone', 'minimal-ui'],
      start_url: '/',
      scope: '/',
      id: '/',
      lang: 'en',
      categories: ['entertainment', 'books'],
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
      twitterCard: 'summary_large_image',
      ogImage: '/ember-raven-hero-atmosphere.jpg',
      ogImageWidth: 1584,
      ogImageHeight: 672,
      ogImageType: 'image/jpeg',
      ogImageAlt: 'A stone monolith carved with a glowing raven, surrounded by floating manga pages'
    }
  },

  sitemap: {
    exclude: ['/api/**', '/auth/**', '/library/**', '/shelf/**', '/downloads/**', '/profile/**', '/read/**'],
    sources: ['/api/__sitemap__/urls'],
    urls: [
      { loc: '/', priority: 1, changefreq: 'daily' },
      { loc: '/browse', priority: 0.9, changefreq: 'daily' }
    ]
  },

  // bgervan/nuxt-umami v3.4.0-bg.2. Heatmaps/replays load recorder.js from the
  // Umami host, so proxy: 'cloak' cannot hide the endpoint. Host/id must be
  // present at build (CI secrets) for recorder.js; runtime env can still
  // override website/endpoint. Enable Replays & Heatmaps on the Umami website.
  umami: {
    enabled: Boolean(umamiHost && umamiId),
    host: umamiHost,
    id: umamiId,
    autoTrack: true,
    ignoreLocalhost: true,
    performance: true,
    heatmap: true,
    replays: true,
    proxy: false,
    urlOptions: {
      excludeSearch: true,
      excludeHash: true
    }
  },

  // Custom provider only — do not use IPX/Sharp on the reader Worker.
  // Widths match MEDIA_ALLOWED_WIDTHS so srcset entries are already allowlisted.
  image: {
    provider: 'skaldPages',
    densities: [1],
    screens: {
      xs: 400,
      sm: 800,
      md: 800,
      lg: 1200,
      xl: 1200,
      xxl: 1200
    },
    providers: {
      skaldPages: {
        name: 'skaldPages',
        provider: '~/providers/skald-pages',
        options: {}
      }
    }
  }
})
