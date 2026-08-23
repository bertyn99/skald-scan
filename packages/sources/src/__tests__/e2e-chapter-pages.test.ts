/**
 * Live end-to-end tests: download chapter page URLs from every FULL provider.
 *
 * Fixtures were chosen from cross-provider probes using 4 catalogue titles:
 *   - Japanese manga: Chainsaw Man / Pandora Hearts / One Piece
 *   - Webtoon/manhwa: Solo Leveling / Star-Embracing Swordmaster
 *   - Chinese manhua: Soul Land / Martial Peak
 *
 * Run (skipped by default):
 *   RUN_E2E=true pnpm --filter @skald-scan/sources test -- src/__tests__/e2e-chapter-pages.test.ts
 *
 * Providers that are blocked upstream (Cloudflare 403, HTTP 522, broken APIs) are
 * listed in SKIPPED_PROVIDERS so the suite still documents full coverage.
 */

import { describe, it, expect } from 'vitest'
import { BUILTIN_SOURCES } from '../builtins'
import { createDefaultRegistry } from '../registry'
import type { SourceChapterPage } from '../types'

const RUN_E2E = process.env.RUN_E2E === 'true' || process.env.RUN_E2E === '1'

interface ChapterFixture {
  sourceId: string
  label: string
  chapterId: string
  minPages?: number
}

/** Providers confirmed working against live APIs (2026-07). */
const WORKING_FIXTURES: ChapterFixture[] = [
  // ── Japanese manga ────────────────────────────────────────────────────────
  {
    sourceId: 'mangadex',
    label: 'JP — Chainsaw Man (Official Colored)',
    chapterId: 'b308d073-899e-4f84-b406-b7a4fe34117d',
    minPages: 10,
  },
  {
    sourceId: 'mangahere',
    label: 'JP — Pandora Hearts',
    chapterId: 'pandora_hearts/v20/c269',
    minPages: 10,
  },
  {
    sourceId: 'weebcentral',
    label: 'JP — One Piece',
    chapterId: '01KW1XHGY2AH8JRBXK5JBRFA5S',
    minPages: 5,
  },
  {
    sourceId: 'comick',
    label: 'JP — One Piece ch.1150',
    chapterId: 'one-piece/J4TJ5AA-chapter-1150-en',
    minPages: 5,
  },
  {
    sourceId: 'mangapill',
    label: 'JP — One Piece ch.1',
    chapterId: '2-10001000/one-piece-chapter-1',
    minPages: 10,
  },

  // ── Webtoon / manhwa ──────────────────────────────────────────────────────
  {
    sourceId: 'mangadex',
    label: 'Webtoon — Star-Embracing Swordmaster',
    chapterId: 'ea1c2737-f7bb-4d63-80d8-97094a128079',
    minPages: 10,
  },
  {
    sourceId: 'mangahere',
    label: 'Webtoon — Solo Leveling',
    chapterId: 'solo_leveling/c202',
    minPages: 5,
  },
  {
    sourceId: 'weebcentral',
    label: 'Webtoon — Solo Leveling',
    chapterId: '01J76XZ666GREP4DQDKEP1YDZG',
    minPages: 10,
  },
  {
    sourceId: 'asurascans',
    label: 'Webtoon — Star-Embracing Swordmaster ch.1',
    chapterId: 'star-embracing-swordmaster/1',
    minPages: 5,
  },
  {
    sourceId: 'flamecomics',
    label: 'Webtoon — Solo Leveling: Ragnarok',
    chapterId: '143_98aac8ae8e54383b',
    minPages: 5,
  },

  // ── Chinese manhua ────────────────────────────────────────────────────────
  {
    sourceId: 'mangadex',
    label: 'Chinese — Soul Land II',
    chapterId: '110e3eaa-d386-4294-bb81-088242fee539',
    minPages: 5,
  },
  {
    sourceId: 'weebcentral',
    label: 'Chinese — Martial Peak',
    chapterId: '01K2AXPVE6A005AV4D5ZC7G2NQ',
    minPages: 5,
  },
]

/** FULL providers that cannot be exercised from server-side fetch today. */
const SKIPPED_PROVIDERS: { sourceId: string, reason: string }[] = [
  { sourceId: 'mangareader', reason: 'MangaReader origin intermittently unreachable (HTTP 522)' },
  { sourceId: 'mangakakalot', reason: 'Cloudflare blocks server-side requests (HTTP 403)' },
  { sourceId: 'comix', reason: 'Comix migrated to client-rendered pages (no SSR chapter images)' },
  { sourceId: 'olympusxyz', reason: 'OlympusXYZ chapter images load client-side only (no SSR/API)' },
  { sourceId: 'japscan', reason: 'Cloudflare blocks content pages; still a Content Source by kind' }
]

function assertChapterPages(pages: SourceChapterPage[], minPages = 1): void {
  expect(pages.length).toBeGreaterThanOrEqual(minPages)
  const urls = pages.map(page => page.url)
  expect(new Set(urls).size).toBe(urls.length)
  for (const page of pages) {
    expect(page.url).toMatch(/^https?:\/\//)
  }
}

async function verifyFirstPageDownload(sourceId: string, url: string): Promise<void> {
  const headers: Record<string, string> = {}
  if (sourceId === 'mangahere') {
    headers.Referer = 'https://www.mangahere.cc/'
    headers.Cookie = 'isAdult=1'
  }
  if (sourceId === 'mangapill') {
    headers.Referer = 'https://mangapill.com/'
  }
  if (sourceId === 'comick') {
    headers.Referer = 'https://comick.art/'
  }

  const response = await fetch(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(25_000),
    redirect: 'follow',
  })

  expect(
    response.ok,
    `expected 2xx downloading first page from ${sourceId}, got ${response.status} for ${url}`,
  ).toBe(true)

  const contentType = response.headers.get('content-type') ?? ''
  expect(
    contentType.startsWith('image/') || contentType.includes('octet-stream'),
    `expected image body from ${sourceId}, got content-type=${contentType}`,
  ).toBe(true)
}

describe.skipIf(!RUN_E2E)('E2E: getChapterPages (FULL providers)', () => {
  const registry = createDefaultRegistry(BUILTIN_SOURCES)

  it('covers every FULL builtin provider (working or documented skip)', () => {
    const fullIds = BUILTIN_SOURCES.factories
      .filter(factory => factory.kind === 'content')
      .map(factory => factory.id)

    const covered = new Set([
      ...WORKING_FIXTURES.map(fixture => fixture.sourceId),
      ...SKIPPED_PROVIDERS.map(skip => skip.sourceId),
    ])

    for (const id of fullIds) {
      expect(covered.has(id), `missing e2e coverage for provider "${id}"`).toBe(true)
    }
  })

  for (const fixture of WORKING_FIXTURES) {
    it(`${fixture.sourceId} — ${fixture.label}`, async () => {
      const source = registry.get(fixture.sourceId)
      expect(source, `unknown source ${fixture.sourceId}`).toBeDefined()

      const pages = await source!.getChapterPages(fixture.chapterId)
      assertChapterPages(pages, fixture.minPages ?? 1)
      await verifyFirstPageDownload(fixture.sourceId, pages[0]!.url)
    }, 90_000)
  }

  for (const { sourceId, reason } of SKIPPED_PROVIDERS) {
    it.skip(`${sourceId} — ${reason}`, () => {
      // Documented upstream blocker; re-enable when the provider is fixed.
    })
  }
})
