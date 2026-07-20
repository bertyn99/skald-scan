import { describe, expect, it } from 'vitest'

import preferencesGetHandler from '../api/reading-preferences/index.get'
import preferencesPutHandler from '../api/reading-preferences/index.put'
import preferenceDeleteHandler from '../api/reading-preferences/[mangaId].delete'
import usersMeGetHandler from '../api/users/me.get'
import usersMePrefsPutHandler from '../api/users/me/preferences.put'

import {
  createAdminEvent,
  createAnonymousEvent,
  createMockD1,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

// ─── GET /api/reading-preferences ───────────────────────

describe('GET /api/reading-preferences', () => {
  it('returns the authenticated user\'s preferences', async () => {
    const db = createMockD1([{
      allResult: {
        results: [{
          id: 'pref-1',
          user_id: 'user-A',
          manga_id: 'manga-1',
          reading_mode: 'vertical',
          quality: 'high',
          precache_enabled: 1,
          created_at: 1700000000,
          updated_at: 1700000001
        }]
      }
    }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db }
    })

    const result = await preferencesGetHandler(event)

    expect(result.items).toHaveLength(1)
  })

  it('returns empty list when user has no preferences', async () => {
    const db = createMockD1([{ allResult: { results: [] } }])
    const event = createReaderEvent({ env: { DB: db } })

    const result = await preferencesGetHandler(event)

    expect(result.items).toEqual([])
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({})
    await expectThrowWithStatus(401)(() => preferencesGetHandler(event))
  })
})

// ─── PUT /api/reading-preferences ───────────────────────

describe('PUT /api/reading-preferences', () => {
  it('upserts a per-manga preference with valid input', async () => {
    const db = createMockD1([{
      allResult: {
        results: [{
          id: 'pref-1',
          user_id: 'user-A',
          manga_id: 'manga-1',
          reading_mode: 'vertical',
          quality: 'high',
          precache_enabled: 1,
          created_at: 1700000000,
          updated_at: 1700000001
        }]
      }
    }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      body: { mangaId: 'manga-1', readingMode: 'rtl-paged', quality: 'high' }
    })

    const result = await preferencesPutHandler(event)

    expect(result.success).toBe(true)
    expect(result.preference).toBeDefined()
  })

  it('rejects invalid readingMode with 400', async () => {
    const event = createReaderEvent({
      body: { readingMode: 'invalid-mode', quality: 'high' }
    })
    await expectThrowWithStatus(400)(() => preferencesPutHandler(event))
  })

  it('rejects invalid quality with 400', async () => {
    const event = createReaderEvent({
      body: { readingMode: 'rtl-paged', quality: 'ultra-hd' }
    })
    await expectThrowWithStatus(400)(() => preferencesPutHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({
      body: { readingMode: 'rtl-paged', quality: 'high' }
    })
    await expectThrowWithStatus(401)(() => preferencesPutHandler(event))
  })
})

// ─── DELETE /api/reading-preferences/:mangaId ───────────

describe('DELETE /api/reading-preferences/:mangaId', () => {
  it('deletes an existing preference', async () => {
    const db = createMockD1([
      { firstResult: { id: 'pref-1', user_id: 'user-A', manga_id: 'manga-1' } },  // exists check
      { runResult: { success: true } }  // delete
    ])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'manga-1' }
    })

    const result = await preferenceDeleteHandler(event)

    expect(result.success).toBe(true)
  })

  it('returns 404 when preference does not exist', async () => {
    const db = createMockD1([{ firstResult: null }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      params: { mangaId: 'manga-nonexistent' }
    })

    await expectThrowWithStatus(404)(() => preferenceDeleteHandler(event))
  })

  it('rejects missing mangaId param with 400', async () => {
    const event = createReaderEvent({})
    await expectThrowWithStatus(400)(() => preferenceDeleteHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ params: { mangaId: 'manga-1' } })
    await expectThrowWithStatus(401)(() => preferenceDeleteHandler(event))
  })
})

// ─── GET /api/users/me ──────────────────────────────────

describe('GET /api/users/me', () => {
  it('returns the authenticated user\'s profile', async () => {
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' }
    })

    // The fixture's TestAuthUser only has id + role. The handler accesses
    // user.email, user.name, user.preferredLanguage which will be undefined
    // in the fixture. We need to augment the authSession for this test.
    event.context.authSession = {
      session: { id: 'sess-1' },
      user: {
        id: 'user-A',
        role: 'reader',
        email: 'test@example.com',
        name: 'Test User',
        preferredLanguage: 'en',
        disabled: false
      } as never
    }

    const result = await usersMeGetHandler(event)

    expect(result.id).toBe('user-A')
    expect(result.email).toBe('test@example.com')
    expect(result.role).toBe('reader')
    expect(result.preferredLanguage).toBe('en')
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({})
    await expectThrowWithStatus(401)(() => usersMeGetHandler(event))
  })
})

// ─── PUT /api/users/me/preferences ──────────────────────

describe('PUT /api/users/me/preferences', () => {
  it('updates preferred language with valid code', async () => {
    const db = createMockD1([{ runResult: { success: true } }])
    const event = createReaderEvent({
      auth: { userId: 'user-A', role: 'reader' },
      env: { DB: db },
      body: { language: 'fr' }
    })

    const result = await usersMePrefsPutHandler(event)

    expect(result.language).toBe('fr')
  })

  it('rejects invalid language code with 400', async () => {
    const event = createReaderEvent({
      body: { language: 'invalid-lang' }
    })
    await expectThrowWithStatus(400)(() => usersMePrefsPutHandler(event))
  })

  it('rejects missing language with 400', async () => {
    const event = createReaderEvent({ body: {} })
    await expectThrowWithStatus(400)(() => usersMePrefsPutHandler(event))
  })

  it('rejects anonymous access with 401', async () => {
    const event = createAnonymousEvent({ body: { language: 'en' } })
    await expectThrowWithStatus(401)(() => usersMePrefsPutHandler(event))
  })
})
