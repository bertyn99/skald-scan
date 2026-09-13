import { defineEventHandler, setResponseHeader } from 'h3'

import { getAdminCatalogStats } from '../../../queries/stats'
import { fetchR2BucketUsage } from '../../../utils/r2-bucket-usage'
import { getCloudflareStorageEnv, requireAdminRole, useDrizzle } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const db = useDrizzle(event)
  const env = getCloudflareStorageEnv(event)

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const stats = await getAdminCatalogStats(db, sevenDaysAgo)

  const r2Bucket = await fetchR2BucketUsage({
    accountId: env.CLOUDFLARE_ACCOUNT_ID ?? '',
    apiToken: env.CLOUDFLARE_API_TOKEN ?? '',
    bucketName: env.R2_BUCKET_NAME ?? ''
  })

  setResponseHeader(event, 'Cache-Control', 'private, max-age=30, stale-while-revalidate=60')

  return {
    ...stats,
    r2Bucket
  }
})
