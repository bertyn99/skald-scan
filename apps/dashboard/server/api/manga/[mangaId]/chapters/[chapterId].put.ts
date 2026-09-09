import { defineEventHandler } from 'h3'

import { updateChapterInManga, type ChapterFieldPatch } from '../../../../queries/chapters'
import {
  useDrizzle,
  readValidatedBody,
  requireEventParam,
  requireAdminRole
} from '../../../../utils/storage'
import { updateChapterBodySchema } from '../../../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const chapterId = requireEventParam(event, 'chapterId')
  const body = await readValidatedBody(event, updateChapterBodySchema)
  const db = useDrizzle(event)

  const updates: ChapterFieldPatch = {}
  if (body.title !== undefined) updates.title = body.title || null
  if (body.chapterNumber !== undefined) updates.chapterNumber = body.chapterNumber

  await updateChapterInManga(db, mangaId, chapterId, updates)

  return { updated: true }
})
