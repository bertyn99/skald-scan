import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_LANGUAGES, Language } from '@skald-scan/shared'
import type { SourceMangaTranslations } from '@skald-scan/sources'

import { buildTranslationRowsFromSource, refreshTranslationsFromSource } from '../utils/translations'
import { claimQueueJob } from '../utils/storage'

import { createMockD1 } from './fixtures'

function buildTranslations(
  titles: Record<string, string>,
  extras?: Partial<SourceMangaTranslations>
): SourceMangaTranslations {
  return {
    titles,
    descriptions: Object.fromEntries(Object.entries(titles).map(([lang]) => [lang, `${lang} desc`])),
    altTitles: {},
    tags: {},
    ...extras
  }
}

describe('buildTranslationRowsFromSource', () => {
  it('emits one row per language present in the manga title', () => {
    const rows = buildTranslationRowsFromSource(
      'm-1',
      buildTranslations({ en: 'Title EN', fr: 'Titre FR', ja: 'タイトル' }),
      [Language.En, Language.Fr, Language.Es]
    )
    expect(rows.map(r => r.language)).toEqual([Language.En, Language.Fr])
    expect(rows[0]).toMatchObject({ mangaId: 'm-1', title: 'Title EN', description: 'en desc' })
    expect(rows[1]).toMatchObject({ language: Language.Fr, title: 'Titre FR' })
  })

  it('flattens alt_titles to a JSON string array per language (not the raw object array)', () => {
    const rows = buildTranslationRowsFromSource(
      'm-1',
      buildTranslations(
        { en: 'Main', fr: 'Principal' },
        {
          descriptions: {},
          altTitles: {
            en: ['Alt EN One', 'Alt EN Two'],
            fr: ['Alt FR Un', 'Alt FR Deux']
          }
        }
      ),
      [Language.En, Language.Fr]
    )

    const enAlt = JSON.parse(rows[0]!.altTitles)
    const frAlt = JSON.parse(rows[1]!.altTitles)

    expect(enAlt).toEqual(['Alt EN One', 'Alt EN Two'])
    expect(frAlt).toEqual(['Alt FR Un', 'Alt FR Deux'])
    expect(typeof enAlt[0]).toBe('string')
  })
})

describe('refreshTranslationsFromSource', () => {
  beforeEach(() => vi.clearAllMocks())

  function buildStubDb() {
    const builders: unknown[] = []
    const chainable = () => {
      const c: Record<string, ReturnType<typeof vi.fn>> = {}
      c.values = vi.fn(() => c)
      c.onConflictDoUpdate = vi.fn(() => c)
      c.where = vi.fn(() => c)
      return c
    }
    const db = {
      insert: vi.fn(() => {
        const c = chainable()
        builders.push(c)
        return c
      }),
      delete: vi.fn(() => {
        const c = chainable()
        builders.push(c)
        return c
      }),
      batch: vi.fn(async (items: unknown[]) => {
        expect(Array.isArray(items)).toBe(true)
        expect(items.length).toBe(builders.length)
        return []
      }),
      _builders: builders
    }
    return db
  }

  it('issues an atomic db.batch with upserts + cleanup delete', async () => {
    const db = buildStubDb()

    await refreshTranslationsFromSource(
      db as never,
      'm-1',
      buildTranslations({ en: 'T', fr: 'TFR' }),
      [Language.En, Language.Fr]
    )

    expect(db.batch).toHaveBeenCalledTimes(1)
    expect(db._builders.length).toBeGreaterThanOrEqual(2)
  })

  it('skips entirely when no languages are configured', async () => {
    const db = buildStubDb()

    const result = await refreshTranslationsFromSource(
      db as never,
      'm-1',
      buildTranslations({ en: 'T' }),
      []
    )

    expect(result.upserted).toBe(0)
    expect(db.batch).not.toHaveBeenCalled()
  })
})

describe('claimQueueJob (atomic reclaim of failed rows)', () => {
  // Stateful mock that mirrors the real ON CONFLICT DO UPDATE WHERE status='failed'
  // semantics: a row that doesn't exist or has status='failed' yields a RETURNING
  // row (claim granted); a 'processing' or 'completed' row yields null (denied).
  // Test code mutates `rowStatus` to simulate failQueueJob/completeQueueJob.
  function buildClaimDb() {
    let rowStatus: 'absent' | 'processing' | 'failed' | 'completed' = 'absent'
    const db = createMockD1([]) as unknown as D1Database
    vi.mocked(db.prepare).mockImplementation(() => ({
      bind: () => ({
        all: vi.fn().mockResolvedValue({ results: [] }),
        first: vi.fn().mockImplementation(async () => {
          if (rowStatus === 'absent' || rowStatus === 'failed') {
            rowStatus = 'processing'
            return { job_id: 'job-x' }
          }
          return null
        }),
        run: vi.fn().mockResolvedValue({ success: true }),
        raw: vi.fn().mockResolvedValue([])
      }),
      all: vi.fn().mockResolvedValue({ results: [] }),
      first: vi.fn().mockResolvedValue(null),
      run: vi.fn().mockResolvedValue({ success: true }),
      raw: vi.fn().mockResolvedValue([])
    }) as ReturnType<D1Database['prepare']>)
    return {
      db,
      setStatus: (next: typeof rowStatus) => { rowStatus = next },
      getStatus: () => rowStatus
    }
  }

  it('grants the first claim and denies a concurrent re-claim', async () => {
    const { db } = buildClaimDb()
    expect(await claimQueueJob(db, 'job-x')).toBe(true)
    // Second call while the row is 'processing' must be denied.
    expect(await claimQueueJob(db, 'job-x')).toBe(false)
  })

  it('re-grants the claim after the row was marked failed (queue retry path)', async () => {
    const { db, setStatus, getStatus } = buildClaimDb()
    expect(await claimQueueJob(db, 'job-x')).toBe(true)
    expect(getStatus()).toBe('processing')
    // Concurrent re-claim while processing is denied.
    expect(await claimQueueJob(db, 'job-x')).toBe(false)
    // Service's failQueueJob flips status to 'failed'.
    setStatus('failed')
    // Queue redelivery: claim must succeed so the work actually retries.
    expect(await claimQueueJob(db, 'job-x')).toBe(true)
    expect(getStatus()).toBe('processing')
  })

  it('denies re-claim once the row is completed (no double-processing)', async () => {
    const { db, setStatus } = buildClaimDb()
    expect(await claimQueueJob(db, 'job-x')).toBe(true)
    setStatus('completed')
    expect(await claimQueueJob(db, 'job-x')).toBe(false)
  })
})

describe('DEFAULT_LANGUAGES sanity', () => {
  it('contains exactly the documented default set', () => {
    expect(DEFAULT_LANGUAGES).toEqual([Language.En, Language.Fr, Language.Es, Language.Pt])
  })
})
