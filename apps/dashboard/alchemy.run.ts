import alchemy from "alchemy";
import { Nuxt } from "alchemy/cloudflare";
import { db, storage, cache, syncQueue, syncDlq, syncDownloadQueue, syncDownloadDlq } from "../../alchemy.run.ts";
import { withAlchemyStateStore } from "../../alchemy-options.ts";

const app = await alchemy("dashboard", withAlchemyStateStore({
  password: process.env.ALCHEMY_PASSWORD ?? "dev-only-alchemy-password",
}));

const dashboardUrl = app.local
  ? (process.env.BETTER_AUTH_URL ?? "http://localhost:3000")
  : (process.env.BETTER_AUTH_URL ?? "https://admin.skaldscan.com");

const readerUrl = app.local
  ? (process.env.READER_URL ?? "http://localhost:3001")
  : (process.env.READER_URL ?? "https://skaldscan.com");

const betterAuthSecret = app.local
  ? (process.env.BETTER_AUTH_SECRET ?? "dev-only-secret-change-me")
  : process.env.BETTER_AUTH_SECRET;
if (!betterAuthSecret) {
  throw new Error("BETTER_AUTH_SECRET is required for non-local dashboard deploys");
}

const seedAdminPassword = app.local
  ? (process.env.SEED_ADMIN_PASSWORD ?? "SkaldAdmin123!")
  : process.env.SEED_ADMIN_PASSWORD;
if (!seedAdminPassword) {
  throw new Error("SEED_ADMIN_PASSWORD is required for non-local dashboard deploys");
}

export const dashboard = await Nuxt("dashboard", {
  name: `skald-scan-${app.stage}-dashboard`,
  limits: { cpu_ms: 300_000 },
  ...(app.local
    ? {}
    : {
        domains: [
          {
            domainName: "admin.skaldscan.com",
            adopt: true,
          },
        ],
        build: {
          env: {
            BETTER_AUTH_URL: dashboardUrl,
            READER_URL: readerUrl,
            NUXT_PUBLIC_DASHBOARD_URL: dashboardUrl,
          },
        },
      }),
  bindings: {
    DB: db,
    STORAGE: storage,
    CACHE: cache,
    SYNC_QUEUE: syncQueue,
    SYNC_DOWNLOAD_QUEUE: syncDownloadQueue,
    BETTER_AUTH_SECRET: alchemy.secret(betterAuthSecret),
    BETTER_AUTH_URL: dashboardUrl,
    READER_URL: readerUrl,
    SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL ?? "admin@skald-scan.test",
    SEED_ADMIN_PASSWORD: seedAdminPassword,
    SEED_ADMIN_NAME: process.env.SEED_ADMIN_NAME ?? "Skald Admin",
  },
  eventSources: [
    {
      queue: syncQueue,
      settings: {
        batchSize: 1,
        maxConcurrency: 3,
        maxRetries: 3,
        deadLetterQueue: syncDlq,
      },
    },
    {
      queue: syncDownloadQueue,
      settings: {
        batchSize: 5,
        maxConcurrency: 20,
        maxRetries: 3,
        deadLetterQueue: syncDownloadDlq,
      },
    },
    {
      queue: syncDlq,
      settings: {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0,
      },
    },
    {
      queue: syncDownloadDlq,
      settings: {
        batchSize: 10,
        maxConcurrency: 2,
        maxRetries: 0,
      },
    },
  ],
  dev: {
    command: "pnpm exec nuxt dev --port 3000",
  },
});

await app.finalize();
