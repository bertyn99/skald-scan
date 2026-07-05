#!/usr/bin/env bash
# Wipe local Miniflare persistence and re-apply D1 migrations for alchemy dev.
# Stop `pnpm dev` before running.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
DASHBOARD="$ROOT/apps/dashboard"
WRANGLER_CONFIG="$DASHBOARD/.alchemy/local/wrangler.jsonc"
MINIFLARE_D1="$ROOT/.alchemy/miniflare/v3/d1/miniflare-D1DatabaseObject"
WRANGLER_D1="$DASHBOARD/.alchemy/local/.wrangler/state/v3/d1/miniflare-D1DatabaseObject"

echo "Wiping local Miniflare state (D1, R2, KV)..."
rm -rf "$ROOT/.alchemy/miniflare/v3/d1"
rm -rf "$ROOT/.alchemy/miniflare/v3/r2"
rm -rf "$ROOT/.alchemy/miniflare/v3/kv"
rm -rf "$DASHBOARD/.alchemy/local/.wrangler/state/v3/d1"
rm -f "$DASHBOARD/.alchemy/local/skald-scan-bertyn-db.sqlite"

if [[ ! -f "$WRANGLER_CONFIG" ]]; then
  echo "Missing $WRANGLER_CONFIG — run 'pnpm dev' once from apps/dashboard to generate it, then retry."
  exit 1
fi

echo "Applying D1 migrations (wrangler local)..."
(
  cd "$DASHBOARD"
  pnpm exec wrangler d1 migrations apply skald-scan-bertyn-db --local --config .alchemy/local/wrangler.jsonc
)

echo "Syncing migrated D1 into alchemy Miniflare persist path..."
mkdir -p "$MINIFLARE_D1"
cp -a "$WRANGLER_D1"/. "$MINIFLARE_D1"/

echo "Done. Restart dev (apps/dashboard: pnpm dev), clear localhost cookies, then sign in or run seed-admin."
