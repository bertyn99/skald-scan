/** Logical IDs for the infra stack — dashboard/reader refs must match these. */
export const INFRA_STACK = "skald-scan-infra"

export const InfraId = {
  db: "skald-db",
  storage: "skald-manga",
  cache: "skald-cache",
  syncControlDlq: "skald-sync-control-dlq",
  syncControlQueue: "skald-sync-control-queue",
  syncDownloadDlq: "skald-sync-download-dlq",
  syncDownloadQueue: "skald-sync-download-queue"
} as const
