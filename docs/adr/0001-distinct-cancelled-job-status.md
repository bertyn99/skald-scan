# Distinct cancelled Job status

Queue cancel used to mark `processed_jobs` as `failed` with `metadata.cancelled: true`. That made intentional stops look like errors in admin summaries, prune/retry logic, and claim reclaim (`WHERE status = 'failed'`).

We store a distinct **`cancelled`** Job status instead. Cancelled Jobs are terminal and are not auto-retried by `claimQueueJob` (unlike `failed`). Failed remains “finished with an error.”

**Considered:** keep the metadata flag — rejected because filters, counts, and reclaim SQL all key off `status`, so a flag stays easy to miss.
