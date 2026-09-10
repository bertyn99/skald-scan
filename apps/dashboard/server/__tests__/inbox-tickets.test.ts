import { CatalogProposalStatus, CatalogReportKind } from '@skald-scan/shared'
import { describe, expect, it } from 'vitest'

import {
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

describe('CatalogProposalStatus', () => {
  it('keeps pending as the open inbox state', () => {
    expect(CatalogProposalStatus.Pending).toBe('pending')
  })
})
