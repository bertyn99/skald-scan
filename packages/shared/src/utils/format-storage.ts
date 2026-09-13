const DECIMAL_GB = 1_000_000_000
const DECIMAL_MB = 1_000_000

/** Format bytes using decimal GB/MB (matches Cloudflare R2 dashboard). */
export function formatDecimalStorage(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes >= DECIMAL_GB) {
    return `${(bytes / DECIMAL_GB).toFixed(decimals)} GB`
  }
  if (bytes >= DECIMAL_MB) {
    return `${(bytes / DECIMAL_MB).toFixed(decimals)} MB`
  }
  if (bytes >= 1000) {
    return `${(bytes / 1000).toFixed(decimals)} KB`
  }
  return `${Math.round(bytes)} B`
}
