#!/usr/bin/env bash
# Wipe local Alchemy simulators (D1, R2, KV). `pnpm dev` re-applies
# `packages/shared/drizzle-d1` on the next start via D1 `migrationsDir`.
# Stop `pnpm dev` before running.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"

echo "Wiping local Alchemy simulators (D1, R2, KV, cache)..."
rm -rf "$ROOT/.alchemy/local/d1"
rm -rf "$ROOT/.alchemy/local/r2"
rm -rf "$ROOT/.alchemy/local/kv"
rm -rf "$ROOT/.alchemy/local/cache"
rm -rf "$ROOT/.alchemy/miniflare"
rm -rf "$ROOT/apps/dashboard/.alchemy/local"

echo "Done. Restart \`pnpm dev\` from the repo root, clear localhost cookies, then sign in or run seed-admin."
