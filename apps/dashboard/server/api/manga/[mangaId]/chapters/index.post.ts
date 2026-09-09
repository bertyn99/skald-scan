import { chapters } from '@skald-scan/shared'
import { defineEventHandler } from 'h3'

import {
  useDrizzle,
  readValidatedBody,
  requireEventParam,
  requireAdminRole
} from '../../../../utils/storage'
import { createChapterBodySchema } from '../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const body = await readValidatedBody(event, createChapterBodySchema)

  const item = {
    id: crypto.randomUUID(),
    mangaId,
    title: body.title || null,
    chapterNumber: body.chapterNumber,
    language: body.language || 'en',
    pagesCount: body.pagesCount ?? 0,
    scanlator: body.scanlator || null
  }

  const db = useDrizzle(event)
  await db.insert(chapters).values({
    id: item.id,
    mangaId: item.mangaId,
    title: item.title,
    chapterNumber: item.chapterNumber,
    language: item.language,
    pagesCount: item.pagesCount,
    status: 'available',
    scanlator: item.scanlator
  }).run()

  return {
    item
  }
})
