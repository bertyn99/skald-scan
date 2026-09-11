/**
 * Nuxt Website memo hashes files under `rootDir` (the app) plus the lockfile.
 * Workspace packages live outside that tree, so a sources/shared-only commit
 * otherwise noops dashboard/reader (ingest still updates — classic Workers
 * hash the bundled import graph).
 *
 * Globs are relative to each app's `rootDir`. `lockfile: true` is required
 * whenever `include` is set, or pnpm-lock.yaml drops out of the hash.
 */
const APP_AND_LOCKFILE = {
  include: ["**/*"],
  lockfile: true
} as const

export const dashboardNuxtMemo = {
  ...APP_AND_LOCKFILE,
  include: [
    ...APP_AND_LOCKFILE.include,
    "../../packages/shared/src/**",
    "../../packages/sources/src/**"
  ]
} as const

export const readerNuxtMemo = {
  ...APP_AND_LOCKFILE,
  include: [
    ...APP_AND_LOCKFILE.include,
    "../../packages/shared/src/**"
  ]
} as const
