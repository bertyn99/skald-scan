import { describe, expect, it } from 'vitest'
import * as z from 'zod'

import {
  importMangaBodySchema,
  inviteUserBodySchema,
  recomputePopularityBodySchema,
  syncRangeBodySchema,
  upsertProgressBodySchema
} from '../schemas/body'
import { catalogListQuerySchema, chapterProgressQuerySchema, sourceSearchQuerySchema } from '../schemas/query'
import {
  getValidatedQuery,
  parseWithSchema,
  readValidatedBody,
  requireEventParam
} from '../utils/storage'
import { requiredString } from '../schemas/primitives'
import {
  createAdminEvent,
  expectThrowWithStatus,
  isCreateError
} from './fixtures'

describe('parseWithSchema', () => {
  it('returns parsed data when the payload matches', () => {
    const schema = z.object({ title: z.string().min(1) })
    expect(parseWithSchema(schema, { title: 'Psyren' }, 'Invalid request')).toEqual({
      title: 'Psyren'
    })
  })

  it('throws 400 with the first issue message', () => {
    const schema = z.object({ title: requiredString('title is required') })
    try {
      parseWithSchema(schema, {}, 'Invalid request')
      throw new Error('expected parseWithSchema to throw')
    } catch (error) {
      expect(isCreateError(error)).toBe(true)
      if (isCreateError(error)) {
        expect(error.statusCode).toBe(400)
        expect(error.statusMessage).toBe('title is required')
      }
    }
  })
})

describe('readValidatedBody', () => {
  it('reads injected context.body', async () => {
    const event = createAdminEvent({
      body: { sourceId: 'mangadex', sourceMangaId: 'md-1' }
    })
    const body = await readValidatedBody(event, importMangaBodySchema)
    expect(body.sourceId).toBe('mangadex')
    expect(body.sourceMangaId).toBe('md-1')
  })

  it('rejects a missing import sourceId', async () => {
    const event = createAdminEvent({ body: { sourceMangaId: 'md-1' } })
    await expectThrowWithStatus(400)(() => readValidatedBody(event, importMangaBodySchema))
  })

  it('rejects malformed JSON instead of applying empty-body defaults', async () => {
    const event = createAdminEvent({ method: 'POST' })
    delete (event.context as { body?: unknown }).body
    event.node.req.headers['content-type'] = 'application/json'
    ;(event as typeof event & { _requestBody?: string })._requestBody = '{not-json'

    try {
      await readValidatedBody(event, recomputePopularityBodySchema)
      throw new Error('expected malformed JSON to throw')
    } catch (error) {
      expect(isCreateError(error)).toBe(true)
      if (isCreateError(error)) {
        expect(error.statusCode).toBe(400)
        expect(error.statusMessage).not.toBeUndefined()
      }
    }
  })
})

describe('getValidatedQuery', () => {
  it('coerces catalog pagination and trims search', async () => {
    const event = createAdminEvent({
      query: { limit: '20', offset: '5', q: '  one piece  ' }
    })
    const query = await getValidatedQuery(event, catalogListQuerySchema)
    expect(query.limit).toBe(20)
    expect(query.offset).toBe(5)
    expect(query.q).toBe('one piece')
  })

  it('rejects catalog limit above the max', async () => {
    const event = createAdminEvent({ query: { limit: '101' } })
    await expectThrowWithStatus(400)(() => getValidatedQuery(event, catalogListQuerySchema))
  })

  it('requires a search query string', async () => {
    const event = createAdminEvent({ query: { q: '   ' } })
    await expectThrowWithStatus(400)(() => getValidatedQuery(event, sourceSearchQuerySchema))
  })
})

describe('requireEventParam', () => {
  it('returns a present param', () => {
    const event = createAdminEvent({ params: { mangaId: 'manga-1' } })
    expect(requireEventParam(event, 'mangaId')).toBe('manga-1')
  })

  it('rejects a missing param with 400', () => {
    const event = createAdminEvent({ params: {} })
    expect(() => requireEventParam(event, 'mangaId')).toThrow()
  })
})

describe('request body schemas', () => {
  it('accepts a sync-range by chapter numbers', () => {
    const parsed = parseWithSchema(syncRangeBodySchema, {
      sourceId: 'mangadex',
      chapterNumbers: [1, 3]
    }, 'Invalid request body')
    expect(parsed.sourceId).toBe('mangadex')
    expect(parsed.chapterNumbers).toEqual([1, 3])
  })

  it('rejects fromChapter greater than toChapter', () => {
    expect(() => parseWithSchema(syncRangeBodySchema, {
      sourceId: 'mangadex',
      fromChapter: 5,
      toChapter: 1
    }, 'Invalid request body')).toThrow()
  })

  it('requires lastPageRead on progress upserts', () => {
    expect(() => parseWithSchema(upsertProgressBodySchema, {
      mangaId: 'm1',
      chapterId: 'c1'
    }, 'Invalid request body')).toThrow()
  })

  it('accepts epoch ms or ISO updatedAt on progress upserts', () => {
    expect(parseWithSchema(upsertProgressBodySchema, {
      mangaId: 'm1',
      chapterId: 'c1',
      lastPageRead: 5,
      updatedAt: 1_700_000_000_000
    }, 'Invalid request body').updatedAt).toBe(1_700_000_000_000)

    const iso = '2024-01-15T12:00:00.000Z'
    expect(parseWithSchema(upsertProgressBodySchema, {
      mangaId: 'm1',
      chapterId: 'c1',
      lastPageRead: 5,
      updatedAt: iso
    }, 'Invalid request body').updatedAt).toBe(Date.parse(iso))
  })

  it('rejects non-timestamp updatedAt on progress upserts', () => {
    expect(() => parseWithSchema(upsertProgressBodySchema, {
      mangaId: 'm1',
      chapterId: 'c1',
      lastPageRead: 5,
      updatedAt: 'not-a-date'
    }, 'Invalid request body')).toThrow()
  })

  it('requires a valid invite email', () => {
    expect(() => parseWithSchema(inviteUserBodySchema, {
      email: 'not-an-email'
    }, 'Invalid request body')).toThrow()
    expect(parseWithSchema(inviteUserBodySchema, {
      email: 'ops@skaldscan.com'
    }, 'Invalid request body').email).toBe('ops@skaldscan.com')
  })
})

describe('request query schemas', () => {
  it('accepts up to 50 chapter-progress ids', () => {
    const parsed = parseWithSchema(chapterProgressQuerySchema, {
      ids: 'a, b, a'
    }, 'Invalid query')
    expect(parsed.ids).toEqual(['a', 'b'])
  })

  it('rejects an empty chapter-progress ids list', () => {
    expect(() => parseWithSchema(chapterProgressQuerySchema, {
      ids: ' , '
    }, 'Invalid query')).toThrow()
  })
})
