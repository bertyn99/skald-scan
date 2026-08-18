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

const MULTI = ['en', 'fr', 'es', 'pt'] as const
const EN = ['en'] as const
const ES = ['es'] as const
const FR = ['fr'] as const

/**
 * Built-in Source factories.
 *
 * Kind is origin nature: Content Source vs Metadata Source.
 * JapScan is a Content Source even when Cloudflare blocks chapters.
 */
export const BUILTIN_SOURCES: BuiltinSources = {
  factories: [
    { id: 'mangadex', kind: 'content', defaultLanguages: MULTI, create: () => new MangaDexSource({}) },
    { id: 'comick', kind: 'content', defaultLanguages: MULTI, create: () => new ComickSource() },
    { id: 'mangahere', kind: 'content', defaultLanguages: EN, create: () => new MangaHereSource() },
    { id: 'mangapill', kind: 'content', defaultLanguages: EN, create: () => new MangaPillSource() },
    { id: 'mangareader', kind: 'content', defaultLanguages: EN, create: () => new MangaReaderSource() },
    { id: 'asurascans', kind: 'content', defaultLanguages: EN, create: () => new AsuraScansSource() },
    { id: 'weebcentral', kind: 'content', defaultLanguages: EN, create: () => new WeebCentralSource() },
    { id: 'mangakakalot', kind: 'content', defaultLanguages: EN, create: () => new MangaKakalotSource() },
    { id: 'comix', kind: 'content', defaultLanguages: MULTI, create: () => new ComixSource() },
    { id: 'olympusxyz', kind: 'content', defaultLanguages: ES, create: () => new OlympusXYZSource() },
    { id: 'flamecomics', kind: 'content', defaultLanguages: EN, create: () => new FlameComicsSource() },
    { id: 'japscan', kind: 'content', defaultLanguages: FR, create: () => new JapScanSource() },
    { id: 'anilist', kind: 'metadata', defaultLanguages: EN, create: () => new AniListSource() }
  ]
}

export const IDENTITY_TRUSTED_SOURCE_IDS: ReadonlySet<string> = new Set(['anilist', 'mangadex'])
