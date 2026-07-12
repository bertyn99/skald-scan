import { mangaSources } from '@skald-scan/shared'
import { desc } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'
import {
  getDatabaseFromEvent,
  getStorageFromEvent,
  getSyncDownloadQueueFromEvent,
  getSyncQueueFromEvent,
  requireAdminRole,
  useDrizzle
} from '../../utils/storage'

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const checks: Record<string, 'ok' | 'error'> = {
    db: 'ok',
    storage: 'ok',
    controlQueue: 'ok',
    downloadQueue: 'ok'
  }

  try {
    const db = getDatabaseFromEvent(event)
    await db.prepare('SELECT 1').first()
  } catch {
    checks.db = 'error'
  }

  try {
    const storage = getStorageFromEvent(event)
    await storage.get('__health_check__')
  } catch {
    checks.storage = 'error'
  }

  try {
    getSyncQueueFromEvent(event)
  } catch {
    checks.controlQueue = 'error'
  }

  try {
    getSyncDownloadQueueFromEvent(event)
  } catch {
    checks.downloadQueue = 'error'
  }

  let lastCronRun: string | null = null

  try {
    const drizzleDb = useDrizzle(event)
    const latestSync = await drizzleDb
      .select({ lastSyncedAt: mangaSources.lastSyncedAt })
      .from(mangaSources)
      .orderBy(desc(mangaSources.lastSyncedAt))
      .limit(1)
      .get()
    if (latestSync?.lastSyncedAt) {
      lastCronRun = new Date(latestSync.lastSyncedAt).toISOString()
    }
  } catch {
    // lastCronRun not available — non-critical
  }

  const allOk = Object.values(checks).every(v => v === 'ok')

  if (!allOk) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Service unavailable',
      data: { checks }
    })
  }

  return {
    status: 'ok',
    checks,
    lastCronRun,
    timestamp: new Date().toISOString()
  }
})
