import { createError, defineEventHandler } from 'h3'

import {
  assertLocalIngestStorageDev,
  listIngestStorageProfiles
} from '../../../utils/ingest-storage-profile'
import { requireAdminRole } from '../../../utils/storage'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  try {
    assertLocalIngestStorageDev()
  } catch (error) {
    throw createError({
      statusCode: 404,
      statusMessage: String(error)
    })
  }

  return {
    profiles: listIngestStorageProfiles()
  }
})
