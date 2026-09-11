import { AppReportKind, CatalogProposalStatus, CatalogReportKind } from '@skald-scan/shared'
import { describe, expect, it } from 'vitest'

import {
  submitAppReportBodySchema,
  submitCatalogProposalBodySchema,
  submitCatalogReportBodySchema
} from '../schemas/body'
import { looksLikeHttpUrl } from '../services/inbox/tickets'

describe('looksLikeHttpUrl', () => {
  it('rejects http titles and allows normal titles', () => {
    expect(looksLikeHttpUrl('https://mangadex.org/title/abc')).toBe(true)
    expect(looksLikeHttpUrl('Solo Leveling')).toBe(false)
  })
})

describe('submitCatalogProposalBodySchema', () => {
  it('trims and accepts a title', () => {
    expect(submitCatalogProposalBodySchema.parse({ title: '  Solo Leveling  ' })).toEqual({
      title: 'Solo Leveling'
    })
  })

  it('rejects a URL title', () => {
    const result = submitCatalogProposalBodySchema.safeParse({ title: 'https://example.com' })
    expect(result.success).toBe(false)
  })
})

describe('submitCatalogReportBodySchema', () => {
  it('requires a note for Other', () => {
    const result = submitCatalogReportBodySchema.safeParse({
      mangaId: 'm1',
      kind: CatalogReportKind.Other
    })
    expect(result.success).toBe(false)
  })

  it('accepts Other with a short note', () => {
    expect(submitCatalogReportBodySchema.parse({
      mangaId: 'm1',
      kind: CatalogReportKind.Other,
      note: 'Wrong volume order on this title'
    })).toMatchObject({
      mangaId: 'm1',
      kind: CatalogReportKind.Other
    })
  })
})

describe('submitAppReportBodySchema', () => {
  it('requires a note and a reader path', () => {
    const result = submitAppReportBodySchema.safeParse({
      kind: AppReportKind.Layout,
      pagePath: '/browse'
    })
    expect(result.success).toBe(false)
  })

  it('accepts a layout bug on the current page', () => {
    expect(submitAppReportBodySchema.parse({
      kind: AppReportKind.BrokenControl,
      note: 'The next chapter button does nothing',
      pagePath: '/read/m1/c1',
      viewport: '390x844'
    })).toMatchObject({
      kind: AppReportKind.BrokenControl,
      pagePath: '/read/m1/c1',
      viewport: '390x844'
    })
  })

  it('rejects an http pagePath', () => {
    const result = submitAppReportBodySchema.safeParse({
      kind: AppReportKind.Other,
      note: 'Something is broken in the reader',
      pagePath: 'https://example.com/browse'
    })
    expect(result.success).toBe(false)
  })
})

describe('CatalogProposalStatus', () => {
  it('keeps pending as the open inbox state', () => {
    expect(CatalogProposalStatus.Pending).toBe('pending')
  })
})
