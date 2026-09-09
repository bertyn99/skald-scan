import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'

/**
 * Load repo-root `.env` for local ingest runs. Coolify injects env directly —
 * this only helps `pnpm --filter ingest dev` when vars live in `skald-scan/.env`.
 */
export function loadMonorepoEnv(): void {
  const candidates = [
    process.cwd(),
    resolve(process.cwd(), '../..'),
    resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
  ]

  for (const root of candidates) {
    const path = join(root, '.env')
    if (!existsSync(path)) continue
    try {
      loadEnvFile(path)
    } catch {
      // Invalid .env — ignore and continue without it.
    }
    return
  }
}
