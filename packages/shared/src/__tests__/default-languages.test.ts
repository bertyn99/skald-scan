import { describe, expect, it } from 'vitest'

import { DEFAULT_LANGUAGES, Language, SourceId, defaultLanguagesForSource } from '../constants'

describe('defaultLanguagesForSource', () => {
  it('keeps multi-locale catalogs on DEFAULT_LANGUAGES', () => {
    expect(defaultLanguagesForSource(SourceId.MangaDex)).toEqual(DEFAULT_LANGUAGES)
    expect(defaultLanguagesForSource(SourceId.ComicK)).toEqual(DEFAULT_LANGUAGES)
  })

  it('marks FlameComics and other scrapers as EN-only', () => {
    expect(defaultLanguagesForSource(SourceId.FlameComics)).toEqual([Language.En])
    expect(defaultLanguagesForSource(SourceId.MangaHere)).toEqual([Language.En])
    expect(defaultLanguagesForSource(SourceId.AsuraScans)).toEqual([Language.En])
  })

  it('uses locale-specific defaults for Olympus and JapScan', () => {
    expect(defaultLanguagesForSource(SourceId.OlympusXyz)).toEqual([Language.Es])
    expect(defaultLanguagesForSource(SourceId.JapScan)).toEqual([Language.Fr])
  })
})
