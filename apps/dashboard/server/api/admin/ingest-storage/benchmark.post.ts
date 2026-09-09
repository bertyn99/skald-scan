import { createError, defineEventHandler } from 'h3'

import { ingestStorageBenchmarkBodySchema } from '../../../schemas/body'
import { runIngestStorageBenchmark } from '../../../utils/ingest-storage-benchmark'
import {
  assertLocalIngestStorageDev,
  normalizeIngestStorageProfile
} from '../../../utils/ingest-storage-profile'
import {
  getStorageFromEvent,
  readValidatedBody,
  requireAdminRole,
  useDrizzle
} from '../../../utils/storage'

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

  const body = await readValidatedBody(event, ingestStorageBenchmarkBodySchema)

  try {
    const result = await runIngestStorageBenchmark(
      {
        profiles: body.profiles,
        customProfiles: body.customProfiles?.map(profile => normalizeIngestStorageProfile(profile)),
        pageUrls: body.pageUrls,
        chapter: body.chapter,
        sourceChapters: body.sourceChapters,
        persist: body.persist
      },
      {
        db: useDrizzle(event),
        storage: body.persist ? getStorageFromEvent(event) : undefined
      }
    )

    return result
  } catch (error) {
    throw createError({
      statusCode: 400,
      statusMessage: String(error)
    })
  }
})
