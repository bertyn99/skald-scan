import alchemy from "alchemy";
import { Nuxt } from "alchemy/cloudflare";
import { storage } from "../../alchemy.run.ts";
import { withAlchemyStateStore } from "../../alchemy-options.ts";

const app = await alchemy("reader", withAlchemyStateStore());

const dashboardUrl = app.local
  ? (process.env.NUXT_PUBLIC_DASHBOARD_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000")
  : (process.env.NUXT_PUBLIC_DASHBOARD_URL ?? process.env.BETTER_AUTH_URL ?? "https://admin.skaldscan.com");

const readerUrl = app.local
  ? (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? "http://localhost:3001")
  : (process.env.NUXT_PUBLIC_READER_URL ?? process.env.READER_URL ?? "https://skaldscan.com");

export const reader = await Nuxt("reader", {
  name: `skald-scan-${app.stage}-reader`,
  ...(app.local
    ? {}
    : {
        domains: [
          {
            domainName: "skaldscan.com",
            adopt: true,
          },
        ],
        build: {
          env: {
            NUXT_SITE_URL: readerUrl,
            NUXT_SITE_ENV: "production",
            NUXT_PUBLIC_READER_URL: readerUrl,
            NUXT_PUBLIC_DASHBOARD_URL: dashboardUrl,
            READER_URL: readerUrl,
            BETTER_AUTH_URL: dashboardUrl,
          },
        },
      }),
  bindings: {
    STORAGE: storage,
  },
});

await app.finalize();
