import alchemy from "alchemy/cloudflare/nuxt";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ["@nuxt/eslint", "@nuxt/ui", "@nuxt/image", "evlog/nuxt"],

  image: {
    domains: ["uploads.mangadex.org"],
    provider: "none",
  },

  evlog: {
    env: { service: "skald-scan-dashboard" },
    include: ["/api/**"],
  },

  nitro: {
    preset: "cloudflare_module",
    experimental: {
      tasks: true,
      wasm: true,
    },
    wasm: {
      esmImport: true,
    },
    cloudflare: alchemy(),
    storage: {
      cache: {
        driver: "cloudflare-kv-binding",
        binding: "CACHE",
      },
    },
    devStorage: {
      cache: {
        driver: "memory",
      },
    },
    scheduledTasks: {
      "*/30 * * * *": ["sync-chapters"],
      "15,45 * * * *": ["maintain-popularity"],
      "0 3 * * *": ["prune-processed-jobs"],
    },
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

  devtools: {
    enabled: true,
  },

  css: ["~/assets/css/main.css"],

  colorMode: {
    preference: "dark",
    fallback: "dark",
  },

  compatibilityDate: "2026-04-24",

  typescript: {
    tsConfig: {
      include: ["server/types/wasm.d.ts"],
    },
  },

  build: {
    transpile: [
      "@jsquash/jpeg",
      "@jsquash/png",
      "@jsquash/resize",
      "@jsquash/webp",
    ],
  },

  vite: {
    optimizeDeps: {
      exclude: [
        "@jsquash/jpeg",
        "@jsquash/png",
        "@jsquash/resize",
        "@jsquash/webp",
      ],
    },
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: "never",
        braceStyle: "1tbs",
      },
    },
  },
});
