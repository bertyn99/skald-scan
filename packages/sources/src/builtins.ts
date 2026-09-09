import type { BuiltinFactoryContext, BuiltinSources } from './registry'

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

function withFetch(ctx: BuiltinFactoryContext) {
  return ctx.fetch ? { fetch: ctx.fetch } : {}
}

/**
 * Built-in Source factories.
 *
 * Kind is origin nature: Content Source vs Metadata Source.
 * JapScan is a Content Source even when Cloudflare blocks chapters.
 */
export const BUILTIN_SOURCES: BuiltinSources = {
  factories: [
    { id: 'mangadex', kind: 'content', defaultLanguages: MULTI, create: (ctx) => new MangaDexSource(withFetch(ctx)) },
    { id: 'comick', kind: 'content', defaultLanguages: MULTI, create: (ctx) => new ComickSource(withFetch(ctx)) },
    { id: 'mangahere', kind: 'content', defaultLanguages: EN, create: (ctx) => new MangaHereSource(withFetch(ctx)) },
    { id: 'mangapill', kind: 'content', defaultLanguages: EN, create: (ctx) => new MangaPillSource(withFetch(ctx)) },
    { id: 'mangareader', kind: 'content', defaultLanguages: EN, create: (ctx) => new MangaReaderSource(withFetch(ctx)) },
    { id: 'asurascans', kind: 'content', defaultLanguages: EN, create: (ctx) => new AsuraScansSource(withFetch(ctx)) },
    { id: 'weebcentral', kind: 'content', defaultLanguages: EN, create: (ctx) => new WeebCentralSource(withFetch(ctx)) },
    { id: 'mangakakalot', kind: 'content', defaultLanguages: EN, create: (ctx) => new MangaKakalotSource(withFetch(ctx)) },
    { id: 'comix', kind: 'content', defaultLanguages: MULTI, create: (ctx) => new ComixSource(withFetch(ctx)) },
    { id: 'olympusxyz', kind: 'content', defaultLanguages: ES, create: (ctx) => new OlympusXYZSource(withFetch(ctx)) },
    { id: 'flamecomics', kind: 'content', defaultLanguages: EN, create: (ctx) => new FlameComicsSource(withFetch(ctx)) },
    { id: 'japscan', kind: 'content', defaultLanguages: FR, create: (ctx) => new JapScanSource(withFetch(ctx)) },
    { id: 'anilist', kind: 'metadata', defaultLanguages: EN, create: (ctx) => new AniListSource(withFetch(ctx)) }
  ]
}

export const IDENTITY_TRUSTED_SOURCE_IDS: ReadonlySet<string> = new Set(['anilist', 'mangadex'])
