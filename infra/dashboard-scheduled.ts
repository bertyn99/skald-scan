/**
 * Nitro `scheduledTasks` keys must match Cloudflare Cron Triggers on the
 * dashboard Worker. Nitro only dispatches after CF fires `scheduled`;
 * `scheduledTasks` alone does not register triggers.
 *
 * Expressions are UTC.
 */
export const DASHBOARD_SCHEDULED_TASKS: Record<string, string[]> = {
  "*/5 * * * *": ["admit-download-wave"],
  "*/30 * * * *": ["sync-chapters"],
  "15,45 * * * *": ["maintain-popularity"],
  "0 3 * * *": ["prune-processed-jobs"]
}

export const DASHBOARD_CRONS: string[] = Object.keys(DASHBOARD_SCHEDULED_TASKS)
