import alchemy from "alchemy";
import { D1Database, R2Bucket, KVNamespace, Queue } from "alchemy/cloudflare";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL(".", import.meta.url));

const app = await alchemy("skald-scan-infra");

export const db = await D1Database("skald-db", {
  name: `skald-scan-${app.stage}-db`,
  migrationsDir: resolve(repoRoot, "packages/shared/drizzle"),
});

// Note: Cloudflare Polish is not currently configurable via Alchemy.
// To enable Polish (lossy/lossless/off) for this bucket's images,
// configure it in the Cloudflare Dashboard under R2 → skald-scan-${app.stage}-manga → Settings.
export const storage = await R2Bucket("skald-manga", {
  name: `skald-scan-${app.stage}-manga`,
  lifecycle: [{
    id: "expire-temp-uploads",
    enabled: true,
    conditions: { prefix: "temp/" },
    deleteObjectsTransition: {
      condition: { type: "Age", maxAge: 7 * 24 * 60 * 60 },
    },
  }],
});

export const cache = await KVNamespace("skald-cache", {
  title: `skald-scan-${app.stage}-cache`,
});

export const sessions = await KVNamespace("skald-sessions", {
  title: `skald-scan-${app.stage}-sessions`,
});

export const syncDlq = await Queue("skald-sync-dlq", {
  name: `skald-scan-${app.stage}-sync-dlq`,
});

export const syncQueue = await Queue("skald-sync-queue", {
  name: `skald-scan-${app.stage}-sync-queue`,
  dlq: syncDlq,
});

await app.finalize();
