/** Logical IDs for resources in the single `skald-scan` stack. */
export const InfraId = {
  db: "skald-db",
  storage: "skald-manga",
  cache: "skald-cache",
  syncControlDlq: "skald-sync-control-dlq",
  syncControlQueue: "skald-sync-control-queue",
  syncDownloadDlq: "skald-sync-download-dlq",
  syncDownloadQueue: "skald-sync-download-queue"
} as const
