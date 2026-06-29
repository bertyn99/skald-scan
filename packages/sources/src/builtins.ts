import type { BuiltinSources } from './registry'

import { MangaDexSource } from './providers/mangadex/index'
import { AniListSource } from './providers/anilist/index'
import { ComickSource } from './providers/comick/index'
import { MangaHereSource } from './providers/mangahere/index'
import { MangaPillSource } from './providers/mangapill/index'
import { MangaReaderSource } from './providers/mangareader/index'
import { AsuraScansSource } from './providers/asurascans/index'
import { WeebCentralSource } from './providers/weebcentral/index'
import { MangaKakalotSource } from './providers/mangakakalot/index'
import { ComixSource } from './providers/comix/index'
import { OlympusXYZSource } from './providers/olympusxyz/index'
import { JapScanSource } from './providers/japscan/index'
import { FlameComicsSource } from './providers/flamecomics/index'

/**
 * Built-in source registry definition.
 *
 * All 13 providers are registered here.
 * Sources are ordered by priority: FULL (search + chapters + pages) first,
 * then METADATA-only (search + manga info, no chapters/pages).
 *
 * @example
 * ```ts
 * import { createDefaultRegistry, BUILTIN_SOURCES } from '@skald-scan/sources'
 * const registry = createDefaultRegistry(BUILTIN_SOURCES)
 * ```
 */
export const BUILTIN_SOURCES: BuiltinSources = {
  factories: [
    // ── FULL priority: can search, fetch manga info, list chapters, AND download pages ──
    { id: 'mangadex', priority: 'FULL', create: () => new MangaDexSource({}) },
    { id: 'comick', priority: 'FULL', create: () => new ComickSource() },
    { id: 'mangahere', priority: 'FULL', create: () => new MangaHereSource() },
    { id: 'mangapill', priority: 'FULL', create: () => new MangaPillSource() },
    { id: 'mangareader', priority: 'FULL', create: () => new MangaReaderSource() },
    { id: 'asurascans', priority: 'FULL', create: () => new AsuraScansSource() },
    { id: 'weebcentral', priority: 'FULL', create: () => new WeebCentralSource() },
    { id: 'mangakakalot', priority: 'FULL', create: () => new MangaKakalotSource() },
    { id: 'comix', priority: 'FULL', create: () => new ComixSource() },
    { id: 'olympusxyz', priority: 'FULL', create: () => new OlympusXYZSource() },
    { id: 'flamecomics', priority: 'FULL', create: () => new FlameComicsSource() },

    // ── METADATA priority: search + manga info only, NO chapters/pages ──
    { id: 'anilist', priority: 'METADATA', create: () => new AniListSource() },
    { id: 'japscan', priority: 'METADATA', create: () => new JapScanSource() },
  ],
}
